'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel, FieldTitle } from '@daoyuan/ui/field';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Textarea } from '@daoyuan/ui/textarea';
import { ArrowRight, Check, FileJson, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';

import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@daoyuan/domain/mod-content';
import {
  parseTavernJsonImport,
  type TavernJsonImportEntryCandidateV2,
  type TavernJsonImportExistingEntry,
  type TavernJsonImportModeV1,
  type TavernJsonImportPreview,
} from '@daoyuan/editor/domain/tavern-json-import';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';

import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { entryContentCandidateLabel, type TavernImportFailure } from './entry-import';



type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

export type TavernJsonImportCommitInput = Readonly<{
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV2[];
  onProgress: (completed: number, total: number) => void;
}>;

export interface TavernJsonImportDialogProps {
  existingEntries: readonly TavernJsonImportExistingEntry[];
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

function TavernJsonImportSession({
  existingEntries,
  scriptEditingEnabled = false,
  importing,
  onImport,
}: TavernJsonImportSessionProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const FORMAT_COPY = {
  worldbook: translateCopy("formatCopy.completeWorldbook"),
  'regex-single': translateCopy("formatCopy.singleRegex"),
  'regex-batch': translateCopy("formatCopy.multipleRegexRules"),
  'script-single': translateCopy("formatCopy.singleScript"),
} as const;
  const [mode, setMode] = useState<TavernJsonImportModeV1>('append');
  const [source, setSource] = useState('');
  const [sourceError, setSourceError] = useState<FailureMessage | null>(null);
  const renderedSourceError = presentAuthoringFailureNotice(sourceError, messages, locale);
  // A preview belongs to the exact source it parsed; any later source change discards it.
  const [previewState, setPreviewState] = useState<Readonly<{
    source: string;
    preview: TavernJsonImportPreview;
  }> | null>(null);
  const preview = previewState !== null && previewState.source === source ? previewState.preview : null;
  const [readingFile, setReadingFile] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FailureMessage | null>(null);
  const renderedSubmitError = presentAuthoringFailureNotice(submitError, messages, locale);
  const submitFailureDetails = submitError !== null && 'error' in submitError
    ? workshopAuthoringFailureDetails(submitError.error, 'import_draft_entries')
    : null;
  const fileReadSequence = useRef(0);
  const [progress, setProgress] = useState<Readonly<{ completed: number; total: number }> | null>(null);
  const [failures, setFailures] = useState<readonly TavernImportFailure[]>([]);
  const busy = importing || submitting;

  function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const file = event.currentTarget.files?.[0];
      if (!file) return;
      const sequence = ++fileReadSequence.current;
      setFileName(file.name);
      setSourceError(null);
      if (file.size > WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes) {
        setReadingFile(false);
        setSource('');
        setSourceError({ messageKey: "tavernjsonimportsession.theSelectedTavernJsonExceedsThe16MibImport" });
        return;
      }
      setReadingFile(true);
      return yield* Effect.gen(function* () {
        const bytes = yield* awaitPort(file.arrayBuffer());
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (sequence !== fileReadSequence.current) return;
        setReadingFile(false);
        setPreviewState(null);
        setSource(text);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch(() => Effect.sync(() => {
          if (sequence !== fileReadSequence.current) return;
          setReadingFile(false);
          setSource('');
          setSourceError({ messageKey: "tavernjsonimportsession.theSelectedJsonFileCouldNotBeReadAs" });
        })),
      );
    }));
  }

  function createPreview(): void {
    if (readingFile) return;
    setSubmitError(null);
    setPreviewState({
      source,
      preview: parseTavernJsonImport(source, { mode, existingEntries, scriptEditingEnabled }),
    });
  }

  function commit(
    importMode: TavernJsonImportModeV1,
    entries: readonly TavernJsonImportEntryCandidateV2[],
  ): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (busy) return;
      setSubmitting(true);
      setSubmitError(null);
      yield* Effect.gen(function* () {
        setFailures((yield* awaitPort(onImport({
          mode: importMode,
          entries,
          onProgress: (completed, total) => setProgress({ completed, total }),
        }))));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setReplaceConfirmationOpen(false);
          setSubmitError({ error, fallbackKey: "tavernjsonimportsession.tavernJsonCouldNotBeImported" });
        })),
        Effect.ensuring(Effect.sync(() => {
          setProgress(null);
          setSubmitting(false);
        })),
      );
    }));
  }

  function submitImport(): void {
    if (preview?.canImport) void commit(mode, preview.entries);
  }

  // Created entries stay; only the failed resources are retried, appended.
  function retryFailures(): void {
    void commit('append', failures.map(({ candidate }) => candidate));
  }

  const errors = preview?.issues.filter((item) => item.severity === 'error') ?? [];
  const warnings = preview?.issues.filter((item) => item.severity === 'warning') ?? [];

  return (
    <WorkshopModalContent
      className="c-entries-import"
      onEscapeKeyDown={(event) => {
        if (busy) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <WorkshopOverlayHeader>
        <WorkshopModalTitle>{translateCopy("entryworkspace.importTavernJson")}</WorkshopModalTitle>
        <WorkshopModalDescription>
          {scriptEditingEnabled
            ? translateCopy("tavernjsonimportsession.importWorldbookRegexOrOneScript")
            : translateCopy("tavernjsonimportsession.importWorldbookOrRegexFilesExportedFromSillytavern")}</WorkshopModalDescription>
      </WorkshopOverlayHeader>

      <WorkshopOverlayBody className="c-entries-import__body">
        {preview === null ? (
          <div className="c-entries-import__input">
            {existingEntries.length > 0 ? (
              <Field>
                <div className="c-entries-import__mode">
                  <FieldTitle id="tavern-json-import-mode">{translateCopy("tavernjsonimportsession.importMode")}</FieldTitle>
                  <div className="c-segmented" role="group" aria-labelledby="tavern-json-import-mode">
                    <button type="button" className="c-segmented__item" aria-pressed={mode === 'append'} disabled={busy} onClick={() => setMode('append')}>
                      {translateCopy("tavernjsonimportsession.append")}
                    </button>
                    <button type="button" className="c-segmented__item" aria-pressed={mode === 'replace'} disabled={busy} onClick={() => setMode('replace')}>
                      {translateCopy("tavernjsonimportsession.replace")}
                    </button>
                  </div>
                </div>
                {mode === 'replace' ? <FieldDescription>
                  {existingEntries.some(({ type }) => editorEntryKind(type).requiresScriptEditing)
                    ? translateCopy("tavernjsonimportsession.replacementDeletesExistingEntriesIncludingScripts")
                    : translateCopy("tavernjsonimportsession.replacementDeletesExistingWorldbookCharacterAndRegexEntriesOther")}</FieldDescription> : null}
              </Field>
            ) : null}

            <div className="c-panel c-entries-import__upload" aria-busy={readingFile}>
              <FileJson className="c-entries-import__file-icon" aria-hidden="true" />
              <div className="c-entries-import__file-info">
                <FieldLabel htmlFor="tavern-json-import-file">{translateCopy("tavernjsonimportsession.selectTavernJsonFile")}</FieldLabel>
                <span className="c-entries-import__file-name" title={fileName ?? undefined} role="status">
                  {readingFile
                    ? translateCopy("tavernjsonimportsession.readingFile")
                    : fileName ?? translateCopy("tavernjsonimportsession.fileRequirements")}
                </span>
              </div>
              <input
                ref={fileInputRef}
                id="tavern-json-import-file"
                type="file"
                accept=".json,application/json"
                hidden
                aria-invalid={sourceError ? true : undefined}
                aria-describedby={sourceError ? 'tavern-json-source-error' : undefined}
                disabled={busy}
                onChange={(event) => void readFile(event)}
              />
              <div className="c-entries-import__file-actions">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || readingFile}
                  aria-invalid={sourceError ? true : undefined}
                  aria-describedby={sourceError ? 'tavern-json-source-error' : undefined}
                  onClick={() => {
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                      fileInputRef.current.click();
                    }
                  }}
                >
                  {readingFile ? <LoadingIcon /> : fileName && !sourceError ? <Check aria-hidden="true" /> : <Upload aria-hidden="true" />}
                  {fileName ? translateCopy("tavernjsonimportsession.changeFile") : translateCopy("tavernjsonimportsession.chooseFile")}
                </Button>
                {renderedSourceError ? <FeedbackHint label={translateCopy("tavernjsonimportsession.tavernJsonFile")} message={renderedSourceError} descriptionId="tavern-json-source-error" /> : null}
              </div>
            </div>

            <Field>
              <FieldLabel htmlFor="tavern-json-import-source">{translateCopy("tavernjsonimportsession.pasteTavernJson")}</FieldLabel>
              <Textarea
                id="tavern-json-import-source"
                className="c-entries-import__source c-mono"
                value={source}
                disabled={busy}
                placeholder={translateCopy("tavernjsonimportsession.pasteJsonExportedFromSillytavern")}
                spellCheck={false}
                onChange={(event) => {
                  fileReadSequence.current += 1;
                  setReadingFile(false);
                  setFileName(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                  setSource(event.currentTarget.value);
                  setSourceError(null);
                }}
              />
              <FieldDescription>{translateCopy("tavernjsonimportsession.upTo16MibTheDraftChangesOnlyAfter")}</FieldDescription>
            </Field>
          </div>
        ) : (
          <div className="c-entries-import__preview">
            <dl className="c-entries-import__summary">
              <div>
                <dt>{translateCopy("tavernjsonimportsession.sourceFormat")}</dt>
                <dd>{preview.format ? FORMAT_COPY[preview.format] : translateCopy("tavernjsonimportsession.unrecognized")}</dd>
              </div>
              <div>
                <dt>{translateCopy("tavernjsonimportsession.importMethod")}</dt>
                <dd>{mode === 'append' ? translateCopy("tavernjsonimportsession.append") : translateCopy("tavernjsonimportsession.replace")}</dd>
              </div>
              <div>
                <dt>{translateCopy("tavernjsonimportsession.entriesToImport")}</dt>
                <dd>{preview.counts.total}</dd>
              </div>
              <div>
                <dt>{translateCopy("tavernjsonimportsession.type")}</dt>
                <dd>{preview.counts.script > 0 || scriptEditingEnabled
                  ? translateCopy("tavernjsonimportsession.typeCountsWithScripts", {
                    value1: String(preview.counts.worldbook),
                    value2: String(preview.counts.regex),
                    value3: String(preview.counts.script),
                  })
                  : translateCopy("tavernjsonimportsession.typeCounts", { value1: String(preview.counts.worldbook), value2: String(preview.counts.regex) })}</dd>
              </div>
            </dl>

            {errors.length > 0 ? (
              <section className="c-workshop-notice c-entries-import__issues" data-tone="error" role="alert" aria-label={translateCopy("tavernjsonimportsession.cannotImport")}>
                <h3>{translateCopy("tavernjsonimportsession.cannotImport")}</h3>
                <ul>
                  {errors.map((item, index) => (
                    <li key={`${item.code}:${item.path}:${index}`}>
                      <code>{item.path || translateCopy("tavernjsonimportsession.root")}</code>
                      <span>{presentFindingCode({ code: item.diagnosticCode ?? item.code, severity: item.severity, textRange: item.textRange, parameters: item.presentationParameters }, locale)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {warnings.length > 0 ? (
              <section className="c-workshop-notice c-entries-import__issues" data-tone="warning" role="status" aria-label={translateCopy("tavernjsonimportsession.conversionsToCheck")}>
                <h3>{translateCopy("tavernjsonimportsession.needsChecking")}</h3>
                <ul>
                  {warnings.map((item, index) => (
                    <li key={`${item.code}:${item.path}:${index}`}>
                      <code>{item.path || translateCopy("tavernjsonimportsession.root")}</code>
                      <span>{presentFindingCode({ code: item.diagnosticCode ?? item.code, severity: item.severity, textRange: item.textRange, parameters: item.presentationParameters }, locale)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {preview.canImport && warnings.length === 0 && failures.length === 0 ? (
              <p className="c-workshop-notice" data-tone="success" role="status">{translateCopy("tavernjsonimportsession.readyToImport")}</p>
            ) : null}
            {progress ? (
              <p role="status">{translateCopy("tavernjsonimportsession.importProgress", {
                value1: String(Math.min(progress.completed + 1, progress.total)),
                value2: String(progress.total),
              })}</p>
            ) : null}
            {failures.length > 0 ? (
              <section className="c-workshop-notice c-entries-import__issues" data-tone="error" role="alert" aria-label={translateCopy("tavernjsonimportsession.entriesNotImported", { value1: String(failures.length) })}>
                <h3>{translateCopy("tavernjsonimportsession.entriesNotImported", { value1: String(failures.length) })}</h3>
                <p>{translateCopy("tavernjsonimportsession.someEntriesImported")}</p>
                <ul>
                  {failures.map(({ candidate, error }, index) => (
                    <li key={index}>
                      <code>{entryContentCandidateLabel(candidate) || candidate.type}</code>
                      <span>{presentAuthoringFailureNotice({ error, fallbackKey: "tavernjsonimportsession.tavernJsonCouldNotBeImported" }, messages, locale)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </WorkshopOverlayBody>

      <WorkshopOverlayFooter>
        <FeedbackHint label={translateCopy("tavernjsonimportsession.tavernJsonImport")} message={renderedSubmitError}>
          {submitFailureDetails ? <FailureDetails {...submitFailureDetails} /> : null}
        </FeedbackHint>
        {preview === null ? (
          <>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>{translateCopy("tavernjsonimportsession.cancelImport")}</Button>
            </DialogClose>
            <Button
              type="button"
              disabled={busy || readingFile || source.length === 0 || sourceError !== null}
              onClick={createPreview}
            >
              {translateCopy("tavernjsonimportsession.previewConversionResults")}
              <ArrowRight aria-hidden="true" data-icon="inline-end" />
            </Button>
          </>
        ) : (
          <>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>{translateCopy("tavernjsonimportsession.cancelImport")}</Button>
            </DialogClose>
            {/* Entries already created stay; editing would import them again. */}
            {failures.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setPreviewState(null);
                  setSubmitError(null);
                }}
              >
                {translateCopy("tavernjsonimportsession.returnToEdit")}</Button>
            ) : null}
            {failures.length > 0 ? (
              <Button type="button" disabled={busy} onClick={retryFailures}>
                {busy ? <LoadingIcon /> : null}
                {busy ? translateCopy("tavernjsonimportsession.importing") : translateCopy("tavernjsonimportsession.retryFailedEntries")}
              </Button>
            ) : preview.canImport ? (
              <Button
                type="button"
                variant={mode === 'replace' ? 'destructive' : 'default'}
                disabled={busy}
                onClick={() => {
                  if (mode === 'replace') setReplaceConfirmationOpen(true);
                  else submitImport();
                }}
              >
                {busy ? <LoadingIcon /> : null}
                {busy
                  ? translateCopy("tavernjsonimportsession.importing")
                  : mode === 'replace'
                    ? translateCopy("tavernjsonimportsession.continueReplacement")
                    : translateCopy("tavernjsonimportsession.appendEntries", { value1: String(preview.counts.total) })}
              </Button>
            ) : null}
          </>
        )}
      </WorkshopOverlayFooter>

      <ConfirmDialog
        open={replaceConfirmationOpen}
        onOpenChange={(nextOpen) => {
          if (!busy) setReplaceConfirmationOpen(nextOpen);
        }}
        title={translateCopy("replaceExistingEntries2")}
        description={translateCopy("tavernjsonimportsession.thisRemovesExistingEntriesAndAddsImportedEntriesOther", { value1: String(existingEntries.length), value2: String(preview?.counts.total ?? 0) })}
        confirmLabel={translateCopy("tavernjsonimportsession.confirmReplacement")}
        destructive
        busy={busy}
        onConfirm={submitImport}
      />
    </WorkshopModalContent>
  );
}

export function TavernJsonImportDialog({
  existingEntries,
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
          scriptEditingEnabled={scriptEditingEnabled}
          importing={importing}
          onImport={onImport}
        />
      ) : null}
    </Dialog>
  );
}
