'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { TextCodeEditor } from '@daoyuan/ui/text-code-editor';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { Check, File as FileIcon, Import } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';

import {
  parseTavernJsonImport,
  type TavernJsonImportExistingEntry,
  type TavernJsonImportPreview,
} from '@daoyuan/editor/domain/tavern-json-import';
import type { TavernJsonImportModeV1 } from '@daoyuan/editor/domain/entry-mutations';
import type { EditorImportCandidate } from '@daoyuan/editor/domain/kinds';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { dymodArchiveFileCount } from '@daoyuan/domain/dymod/payload-limits';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import {
  presentAuthoringFailureNotice,
  authoringNoticeDetails,
  type AuthoringFailureNotice,
  settleAuthoringFailures,
} from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { formatBytes } from '../assets/asset-files';
import type { TavernImportFailure } from './entry-import';
import { entryTypeLabel } from './kinds/presentation';
import { readTavernJsonFile } from './native-entry-file';
import {
  tavernImportCandidateKeys,
  tavernImportCandidateName,
  tavernImportReviewRows,
  tavernImportRowCounts,
  type TavernImportRow,
  type TavernImportRowStatus,
} from './entry-import-review';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;
type SourceKind = 'file' | 'paste';
type RowFilter = 'all' | TavernImportRowStatus;
/** One parse of a source, with what the review shows of it. */
type ImportReview = Readonly<{
  source: string;
  sourceBytes: number;
  preview: TavernJsonImportPreview;
  rows: readonly TavernImportRow[];
}>;

export type TavernJsonImportCommitInput = Readonly<{
  mode: TavernJsonImportModeV1;
  entries: readonly EditorImportCandidate[];
  onProgress: (completed: number, total: number) => void;
}>;

export interface TavernJsonImportDialogProps {
  existingEntries: readonly TavernJsonImportExistingEntry[];
  /** The Draft's other content, which shares the release's file count. */
  contentSummary: Pick<WorkshopAuthoringEditorReadModelV1['contentSummary'], 'styleCount' | 'hasReadme'> | undefined;
  /** The Editor's script availability; script import exists only while it is on. */
  scriptEditingEnabled?: boolean;
  importing: boolean;
  open: boolean;
  /** Resolves with the Regex/script entries it could not create. */
  onImport: (input: TavernJsonImportCommitInput) => Promise<readonly TavernImportFailure[]>;
  onOpenChange: (open: boolean) => void;
}

type TavernJsonImportSessionProps = Omit<
  TavernJsonImportDialogProps,
  'open' | 'onOpenChange'
>;

const STATUS_BADGE = {
  ready: 'success',
  converted: 'warning',
  'not-imported': 'destructive',
} as const;

const utf8Encoder = new TextEncoder();

function TavernJsonImportSession({
  existingEntries,
  contentSummary,
  scriptEditingEnabled = false,
  importing,
  onImport,
}: TavernJsonImportSessionProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [sourceKind, setSourceKind] = useState<SourceKind>('file');
  const [mode, setMode] = useState<TavernJsonImportModeV1>('append');
  const [source, setSource] = useState('');
  const [sourceError, setSourceError] = useState<FailureMessage | null>(null);
  const renderedSourceError = presentAuthoringFailureNotice(sourceError, messages, locale);
  // A preview belongs to the exact source and mode it parsed; any later source change discards it.
  const [previewState, setPreviewState] = useState<ImportReview | null>(null);
  const review = previewState !== null && previewState.source === source ? previewState : null;
  const [filter, setFilter] = useState<RowFilter>('all');
  const [readingFile, setReadingFile] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<Readonly<{ name: string; size: number }> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FailureMessage | null>(null);
  const renderedSubmitError = presentAuthoringFailureNotice(submitError, messages, locale);
  const submitFailureDetails = authoringNoticeDetails(submitError, 'import_draft_entries');
  const fileReadSequence = useRef(0);
  const [progress, setProgress] = useState<Readonly<{ completed: number; total: number }> | null>(null);
  const [failures, setFailures] = useState<readonly TavernImportFailure[]>([]);
  const busy = importing || submitting;
  const step = submitting
    ? 'importing'
    : failures.length > 0
      ? 'done'
      : review !== null
        ? 'review'
        : 'source';

  function parse(
    text: string,
    importMode: TavernJsonImportModeV1,
    sourceBytes = utf8Encoder.encode(text).byteLength,
  ): void {
    setSubmitError(null);
    setFilter('all');
    const parsed = parseTavernJsonImport(text, { mode: importMode, existingEntries, scriptEditingEnabled });
    setPreviewState({ source: text, sourceBytes, preview: parsed, rows: tavernImportReviewRows(parsed) });
  }

  function readFile(selected: File | undefined): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (!selected || busy) return;
      const sequence = ++fileReadSequence.current;
      setFile({ name: selected.name, size: selected.size });
      setSourceError(null);
      setReadingFile(true);
      const read = yield* readTavernJsonFile(selected);
      if (sequence !== fileReadSequence.current) return;
      setReadingFile(false);
      if (!read.ok) {
        setSource('');
        setSourceError({ messageKey: read.reason === 'too-large'
          ? "tavernjsonimportsession.theSelectedTavernJsonExceedsThe16MibImport"
          : "tavernjsonimportsession.theSelectedJsonFileCouldNotBeReadAs" });
        return;
      }
      setSource(read.text);
      parse(read.text, mode, selected.size);
    }));
  }

  function chooseFile(): void {
    if (busy || !fileInputRef.current) return;
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  }

  function changePaste(value: string): void {
    // Typing supersedes any file read still in flight.
    fileReadSequence.current += 1;
    setReadingFile(false);
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setSource(value);
    setSourceError(null);
  }

  function changeMode(next: TavernJsonImportModeV1): void {
    setMode(next);
    // Identity checks differ by mode, so the review follows the mode.
    if (review !== null) parse(source, next, review.sourceBytes);
  }

  function backToSource(): void {
    setPreviewState(null);
    setSubmitError(null);
  }

  function commit(
    importMode: TavernJsonImportModeV1,
    entries: readonly EditorImportCandidate[],
  ): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (busy) return;
      setSubmitting(true);
      setSubmitError(null);
      setProgress({ completed: 0, total: entries.length });
      yield* Effect.gen(function* () {
        setFailures((yield* awaitPort(onImport({
          mode: importMode,
          entries,
          onProgress: (completed, total) => setProgress({ completed, total }),
        }))));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setSubmitError({ error, fallbackKey: "tavernjsonimportsession.tavernJsonCouldNotBeImported" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setProgress(null);
          setSubmitting(false);
        })),
      );
    }));
  }

  // Created entries stay; only the failed resources are retried, appended.
  function retryFailures(): void {
    void commit('append', failures.map(({ candidate }) => candidate));
  }

  function dropFile(event: DragEvent<HTMLButtonElement>): void {
    event.preventDefault();
    setDragging(false);
    void readFile(event.dataTransfer.files[0]);
  }

  const stepLabel = {
    source: translateCopy("tavernimport.stepSource"),
    review: translateCopy("tavernimport.stepReview"),
    importing: translateCopy("tavernimport.stepImporting"),
    done: translateCopy("tavernimport.stepDone"),
  }[step];

  const sourceHintId = 'tavern-json-import-source-hint';
  const sourceStep = (
    <>
      <div className="c-tavern-import__body c-tavern-import__source">
        <div className="c-segmented" role="group" aria-label={translateCopy("tavernimport.source")}>
          {(['file', 'paste'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className="c-segmented__item"
              aria-pressed={sourceKind === kind}
              onClick={() => setSourceKind(kind)}
            >
              {kind === 'file' ? translateCopy("tavernimport.sourceFile") : translateCopy("tavernimport.sourcePaste")}
            </button>
          ))}
        </div>
        <input
          ref={fileInputRef}
          id="tavern-json-import-file"
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={translateCopy("tavernimport.sourceFile")}
          aria-invalid={sourceError ? true : undefined}
          aria-describedby={sourceHintId}
          disabled={busy}
          onChange={(event) => void readFile(event.currentTarget.files?.[0])}
        />
        {sourceKind === 'file' ? (
          <button
            type="button"
            className={dragging ? 'c-dropzone c-tavern-import__drop is-active' : 'c-dropzone c-tavern-import__drop'}
            aria-busy={readingFile}
            aria-describedby={sourceHintId}
            disabled={busy || readingFile}
            onClick={chooseFile}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={dropFile}
          >
            <span className="c-dropzone__icon" aria-hidden="true">
              {readingFile ? <LoadingIcon /> : <Import />}
            </span>
            <b>{readingFile ? translateCopy("tavernjsonimportsession.readingFile") : translateCopy("tavernimport.dropTitle")}</b>
            <small>
              {scriptEditingEnabled
                ? translateCopy("tavernimport.dropDetailWithScripts")
                : translateCopy("tavernimport.dropDetail")}
            </small>
          </button>
        ) : (
          <div className="c-tavern-import__paste">
            <TextCodeEditor
              id="tavern-json-import-source"
              className="c-tavern-import__code"
              value={source}
              language="text"
              disabled={busy}
              placeholder={translateCopy("tavernjsonimportsession.pasteJsonExportedFromSillytavern")}
              aria-label={translateCopy("tavernjsonimportsession.pasteJsonExportedFromSillytavern")}
              aria-describedby={sourceHintId}
              onChange={changePaste}
            />
          </div>
        )}
        <p
          id={sourceHintId}
          className={renderedSourceError ? 'c-tavern-import__hint is-error' : 'c-tavern-import__hint'}
          role={renderedSourceError ? 'alert' : undefined}
        >
          {renderedSourceError
            ? file ? `${file.name} · ${renderedSourceError}` : renderedSourceError
            : translateCopy("tavernimport.nothingChanges")}
        </p>
      </div>
      <div className="c-tavern-import__foot">
        <span />
        <DialogClose asChild>
          <Button type="button" variant="outline">{translateCopy("tavernjsonimportsession.cancelImport")}</Button>
        </DialogClose>
        <Button
          type="button"
          disabled={sourceKind === 'file' || busy || readingFile || source.length === 0 || sourceError !== null}
          onClick={() => parse(source, mode)}
        >
          {translateCopy("tavernjsonimportsession.previewConversionResults")}
        </Button>
      </div>
    </>
  );

  return (
    <DialogContent
      className="c-tavern-import"
      closeLabel={translateCopy("tavernimport.close")}
      onEscapeKeyDown={(event) => {
        if (busy) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <div className="c-tavern-import__head">
        <DialogTitle>{translateCopy("entryworkspace.importTavernJson")}</DialogTitle>
        <DialogDescription>{stepLabel}</DialogDescription>
      </div>
      {step === 'source' ? sourceStep : null}
      {step === 'review' && review !== null ? (
        <TavernJsonImportReview
          review={review}
          fileLabel={file?.name ?? translateCopy("tavernimport.pastedJson")}
          existingEntries={existingEntries}
          contentSummary={contentSummary}
          mode={mode}
          filter={filter}
          busy={busy}
          submitError={renderedSubmitError}
          submitFailureDetails={submitFailureDetails}
          onFilter={setFilter}
          onMode={changeMode}
          onBack={backToSource}
          onConfirm={() => void commit(mode, review.preview.entries)}
        />
      ) : null}
      {step === 'importing' ? (
        <>
          <div className="c-tavern-import__body c-tavern-import__status" role="status">
            <b>{translateCopy("tavernimport.importingProgress", {
              value1: String(progress?.completed ?? 0),
              value2: String(progress?.total ?? 0),
            })}</b>
            <div className="c-tavern-import__meter">
              <span style={{ width: `${progress && progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0}%` }} />
            </div>
            <p className="c-tavern-import__hint">{translateCopy("tavernimport.keepOpen")}</p>
          </div>
          <div className="c-tavern-import__foot">
            <span />
            <Button type="button" disabled>
              <LoadingIcon />
              {translateCopy("tavernjsonimportsession.importing")}
            </Button>
          </div>
        </>
      ) : null}
      {step === 'done' ? (
        <TavernJsonImportDone
          review={review}
          failures={failures}
          busy={busy}
          submitError={renderedSubmitError}
          submitFailureDetails={submitFailureDetails}
          onRetry={retryFailures}
        />
      ) : null}
    </DialogContent>
  );
}

type FailureDetailsProps = ReturnType<typeof authoringNoticeDetails>;

function FooterFeedback({ message, details }: Readonly<{ message: string | null; details: FailureDetailsProps | null }>) {
  const translateCopy = useTranslations(messages);
  return (
    <span>
      <FeedbackHint label={translateCopy("tavernjsonimportsession.tavernJsonImport")} message={message}>
        {details ? <FailureDetails {...details} /> : null}
      </FeedbackHint>
    </span>
  );
}

function TavernJsonImportReview({
  review: { preview, rows, sourceBytes },
  fileLabel,
  existingEntries,
  contentSummary,
  mode,
  filter,
  busy,
  submitError,
  submitFailureDetails,
  onFilter,
  onMode,
  onBack,
  onConfirm,
}: Readonly<{
  review: ImportReview;
  fileLabel: string;
  existingEntries: readonly TavernJsonImportExistingEntry[];
  contentSummary: TavernJsonImportDialogProps['contentSummary'];
  mode: TavernJsonImportModeV1;
  filter: RowFilter;
  busy: boolean;
  submitError: string | null;
  submitFailureDetails: FailureDetailsProps | null;
  onFilter: (filter: RowFilter) => void;
  onMode: (mode: TavernJsonImportModeV1) => void;
  onBack: () => void;
  onConfirm: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const counts = tavernImportRowCounts(rows);
  const shown = filter === 'all' ? rows : rows.filter(({ status }) => status === filter);
  const format = {
    worldbook: translateCopy("tavernimport.formatWorldbook"),
    'regex-single': translateCopy("tavernimport.formatRegexSingle"),
    'regex-batch': translateCopy("tavernimport.formatRegexBatch"),
    'script-single': translateCopy("tavernimport.formatScript"),
  } as const;
  const typeCounts = preview.counts.script > 0 || preview.format === 'script-single'
    ? translateCopy("tavernimport.countsWithScripts", {
      value1: String(preview.counts.worldbook),
      value2: String(preview.counts.regex),
      value3: String(preview.counts.script),
    })
    : translateCopy("tavernimport.counts", {
      value1: String(preview.counts.worldbook),
      value2: String(preview.counts.regex),
    });
  const filters: readonly (readonly [RowFilter, string, number])[] = [
    ['all', translateCopy("tavernimport.filterAll"), rows.length],
    ['ready', translateCopy("tavernimport.statusReady"), counts.ready],
    ['converted', translateCopy("tavernimport.statusConverted"), counts.converted],
    ['not-imported', translateCopy("tavernimport.statusBlocked"), counts['not-imported']],
  ];
  const replace = mode === 'replace';
  const replacesScripts = existingEntries.some(({ type }) => editorEntryKind(type).requiresScriptEditing);
  const modeText = !preview.canImport
    ? translateCopy("tavernimport.blockedText")
    : replace
      ? translateCopy(replacesScripts ? "tavernimport.replaceTextWithScripts" : "tavernimport.replaceText", {
        value1: String(preview.counts.total),
        value2: String(existingEntries.length),
      })
      : translateCopy("tavernimport.appendText", {
        value1: String(preview.counts.total),
        value2: String(existingEntries.length),
      });
  const danger = replace || !preview.canImport;
  const fileLimit = WORKSHOP_DYMOD_LIMITS.archiveEntries;
  const projectedFiles = contentSummary && dymodArchiveFileCount({
    ...contentSummary,
    entryCount: preview.counts.total + (replace ? 0 : existingEntries.length),
  });

  return (
    <>
      <div className="c-tavern-import__body c-tavern-import__review">
        <div className="c-tavern-import__file">
          <FileIcon aria-hidden="true" />
          <span className="c-tavern-import__file-text">
            <b title={fileLabel}>{fileLabel}</b>
            <small>{translateCopy("tavernimport.fileMeta", {
              value1: formatBytes(sourceBytes),
              value2: preview.format ? format[preview.format] : translateCopy("tavernimport.formatUnknown"),
              value3: typeCounts,
            })}</small>
          </span>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onBack}>
            {translateCopy("tavernjsonimportsession.changeFile")}
          </Button>
        </div>
        <div className="c-segmented c-tavern-import__filter" role="group" aria-label={translateCopy("tavernimport.show")}>
          {filters.map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              className="c-segmented__item"
              aria-pressed={filter === key}
              onClick={() => onFilter(key)}
            >
              {label}
              <small className="c-tavern-import__count">{count}</small>
            </button>
          ))}
        </div>
        <TavernJsonImportRows rows={shown} />
        <div className={danger ? 'c-tavern-import__mode is-danger' : 'c-tavern-import__mode'}>
          {existingEntries.length > 0 ? (
            <div className="c-tavern-import__field">
              <span className="c-tavern-import__label" id="tavern-json-import-mode">{translateCopy("tavernimport.mode")}</span>
              <div className="c-segmented c-segmented--fill" role="group" aria-labelledby="tavern-json-import-mode">
                {(['append', 'replace'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="c-segmented__item"
                    aria-pressed={mode === key}
                    disabled={busy}
                    onClick={() => onMode(key)}
                  >
                    {key === 'append'
                      ? translateCopy("tavernjsonimportsession.append")
                      : translateCopy("tavernjsonimportsession.replace")}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <p role={preview.canImport ? undefined : 'alert'}>{modeText}</p>
        </div>
        {preview.canImport && projectedFiles !== undefined ? (
          <p className={projectedFiles > fileLimit ? 'c-tavern-import__hint is-error' : 'c-tavern-import__hint'}>
            {translateCopy(projectedFiles > fileLimit ? "tavernimport.filesOver" : "tavernimport.filesLeft", {
              value1: projectedFiles.toLocaleString(locale),
              value2: fileLimit.toLocaleString(locale),
              value3: Math.abs(fileLimit - projectedFiles).toLocaleString(locale),
            })}
          </p>
        ) : null}
      </div>
      <div className="c-tavern-import__foot">
        <FooterFeedback message={submitError} details={submitFailureDetails} />
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          {translateCopy("tavernjsonimportsession.returnToEdit")}
        </Button>
        <Button
          type="button"
          variant={replace ? 'destructive' : 'default'}
          disabled={busy || !preview.canImport}
          onClick={onConfirm}
        >
          {replace
            ? translateCopy(preview.counts.total === 1 ? "tavernimport.confirmReplaceOne" : "tavernimport.confirmReplace", { value1: String(preview.counts.total) })
            : translateCopy(preview.counts.total === 1 ? "tavernimport.confirmAppendOne" : "tavernimport.confirmAppend", { value1: String(preview.counts.total) })}
        </Button>
      </div>
    </>
  );
}

function TavernJsonImportRows({ rows }: Readonly<{ rows: readonly TavernImportRow[] }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const statusLabel = {
    ready: translateCopy("tavernimport.statusReady"),
    converted: translateCopy("tavernimport.statusConverted"),
    'not-imported': translateCopy("tavernimport.statusBlocked"),
  } as const;

  return (
    <TooltipProvider delayDuration={250}>
      <ul className="c-tavern-import__list">
        {rows.map((row) => {
          const { candidate } = row;
          const name = candidate
            ? tavernImportCandidateName(candidate) || translateCopy("tavernimport.untitled")
            : row.path || translateCopy("tavernimport.wholeFile");
          const keys = candidate ? tavernImportCandidateKeys(candidate) : [];
          const detail = candidate === null
            ? null
            : candidate.type === 'worldbook'
              ? `${entryTypeLabel(candidate.type, locale)} · ${keys.length > 0 ? keys.join(translateCopy("tavernimport.keySeparator")) : translateCopy("tavernimport.noKeywords")}`
              : entryTypeLabel(candidate.type, locale);
          return (
            <li key={row.path} className={`c-tavern-import__row c-tavern-import__row--${row.status}`}>
              <span className="c-tavern-import__row-text">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <b tabIndex={0}>{name}</b>
                  </TooltipTrigger>
                  <TooltipContent side="top">{name}</TooltipContent>
                </Tooltip>
                {detail ? <small>{detail}</small> : null}
                {row.issues.map((issue, index) => (
                  <small key={`${issue.code}:${issue.path}:${index}`} className="c-tavern-import__note">
                    {presentFindingCode({
                      code: issue.diagnosticCode ?? issue.code,
                      severity: issue.severity,
                      textRange: issue.textRange,
                      parameters: issue.presentationParameters,
                    }, locale)}
                  </small>
                ))}
              </span>
              <Badge variant={STATUS_BADGE[row.status]}>{statusLabel[row.status]}</Badge>
            </li>
          );
        })}
      </ul>
    </TooltipProvider>
  );
}

function TavernJsonImportDone({
  review,
  failures,
  busy,
  submitError,
  submitFailureDetails,
  onRetry,
}: Readonly<{
  review: ImportReview | null;
  failures: readonly TavernImportFailure[];
  busy: boolean;
  submitError: string | null;
  submitFailureDetails: FailureDetailsProps | null;
  onRetry: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const total = review?.preview.counts.total ?? failures.length;
  const failed = new Set<unknown>(failures.map(({ candidate }) => candidate));
  const converted = review === null
    ? 0
    : review.rows
      .filter(({ candidate, status }) => status === 'converted' && candidate !== null && !failed.has(candidate))
      .length;
  const importedCount = Math.max(total - failures.length, 0);
  const summary = [
    converted > 0 ? translateCopy(converted === 1 ? "tavernimport.doneConvertedOne" : "tavernimport.doneConverted", { value1: String(converted) }) : null,
    translateCopy(failures.length === 1 ? "tavernimport.doneNotImportedOne" : "tavernimport.doneNotImported", { value1: String(failures.length) }),
  ].filter(Boolean).join(' ');

  return (
    <>
      <div className="c-tavern-import__body c-tavern-import__status c-tavern-import__done">
        <span className="c-tavern-import__ok" aria-hidden="true"><Check /></span>
        <b>{translateCopy(importedCount === 1 ? "tavernimport.doneTitleOne" : "tavernimport.doneTitle", { value1: String(importedCount) })}</b>
        <p className="c-tavern-import__hint">{summary}</p>
        <ul
          className="c-tavern-import__list"
          role="alert"
          aria-label={translateCopy(failures.length === 1 ? "tavernjsonimportsession.entriesNotImportedOne" : "tavernjsonimportsession.entriesNotImported", { value1: String(failures.length) })}
        >
          {failures.map(({ candidate, error }, index) => (
            <li key={index} className="c-tavern-import__row c-tavern-import__row--not-imported">
              <span className="c-tavern-import__row-text">
                <b>{tavernImportCandidateName(candidate) || entryTypeLabel(candidate.type, locale)}</b>
                <small className="c-tavern-import__note">
                  {presentAuthoringFailureNotice({ error, fallbackKey: "tavernjsonimportsession.tavernJsonCouldNotBeImported" }, messages, locale)}
                </small>
              </span>
              <Badge variant="destructive">{translateCopy("tavernimport.statusNotImported")}</Badge>
            </li>
          ))}
        </ul>
      </div>
      <div className="c-tavern-import__foot">
        <FooterFeedback message={submitError} details={submitFailureDetails} />
        <Button type="button" variant="outline" disabled={busy} onClick={onRetry}>
          {translateCopy("tavernjsonimportsession.retryFailedEntries")}
        </Button>
        <DialogClose asChild>
          <Button type="button" disabled={busy}>{translateCopy("tavernimport.closeDone")}</Button>
        </DialogClose>
      </div>
    </>
  );
}

export function TavernJsonImportDialog({
  existingEntries,
  contentSummary,
  scriptEditingEnabled = false,
  importing,
  open,
  onImport,
  onOpenChange,
}: TavernJsonImportDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!importing || nextOpen) onOpenChange(nextOpen);
      }}
    >
      {open ? (
        <TavernJsonImportSession
          existingEntries={existingEntries}
          contentSummary={contentSummary}
          scriptEditingEnabled={scriptEditingEnabled}
          importing={importing}
          onImport={onImport}
        />
      ) : null}
    </Dialog>
  );
}
