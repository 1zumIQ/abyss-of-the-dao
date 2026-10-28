'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { FeedbackHint, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';
import { Textarea } from '@daoyuan/ui/textarea';
import { useRef, useState, type ChangeEvent } from 'react';

import {
  parseTavernJsonImport,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES,
  type TavernJsonImportEntryCandidateV2,
  type TavernJsonImportExistingEntry,
  type TavernJsonImportModeV1,
  type TavernJsonImportPreview,
} from '@daoyuan/editor/domain/tavern-json-import';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import { workshopAuthoringFailureDetails } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';



type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en }>
  | Readonly<{ messageKey: keyof typeof messages.en }>;

export type TavernJsonImportCommitInput = Readonly<{
  mode: TavernJsonImportModeV1;
  entries: readonly TavernJsonImportEntryCandidateV2[];
}>;

export interface TavernJsonImportDialogProps {
  existingEntries: readonly TavernJsonImportExistingEntry[];
  /** The Editor's script availability; script import exists only while it is on. */
  scriptEditingEnabled?: boolean;
  importing: boolean;
  open: boolean;
  onImport: (input: TavernJsonImportCommitInput) => Promise<void>;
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
  const renderedSourceError = sourceError === null
    ? null
    : 'messageKey' in sourceError
      ? translateCopy(sourceError.messageKey)
      : presentWorkshopAuthoringFailure(sourceError.error, translateCopy(sourceError.fallbackKey), locale);
  // A preview belongs to the exact source it parsed; any later source change discards it.
  const [previewState, setPreviewState] = useState<Readonly<{
    source: string;
    preview: TavernJsonImportPreview;
  }> | null>(null);
  const preview = previewState !== null && previewState.source === source ? previewState.preview : null;
  const [readingFile, setReadingFile] = useState(false);
  const [replaceConfirmationOpen, setReplaceConfirmationOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<FailureMessage | null>(null);
  const renderedSubmitError = submitError === null
    ? null
    : 'messageKey' in submitError
      ? translateCopy(submitError.messageKey)
      : presentWorkshopAuthoringFailure(submitError.error, translateCopy(submitError.fallbackKey), locale);
  const submitFailureDetails = submitError !== null && 'error' in submitError
    ? workshopAuthoringFailureDetails(submitError.error, 'import_draft_entries')
    : null;
  const fileReadSequence = useRef(0);
  const busy = importing || submitting;

  async function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const sequence = ++fileReadSequence.current;
    setSourceError(null);
    if (file.size > WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES) {
      setReadingFile(false);
      setSource('');
      setSourceError({ messageKey: "tavernjsonimportsession.theSelectedTavernJsonExceedsThe16MibImport" });
      return;
    }
    setReadingFile(true);
    try {
      const bytes = await file.arrayBuffer();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (sequence !== fileReadSequence.current) return;
      setReadingFile(false);
      setPreviewState(null);
      setSource(text);
    } catch {
      if (sequence !== fileReadSequence.current) return;
      setReadingFile(false);
      setSource('');
      setSourceError({ messageKey: "tavernjsonimportsession.theSelectedJsonFileCouldNotBeReadAs" });
    }
  }

  function createPreview(): void {
    if (readingFile) return;
    setSubmitError(null);
    setPreviewState({
      source,
      preview: parseTavernJsonImport(source, { mode, existingEntries, scriptEditingEnabled }),
    });
  }

  async function submitImport(): Promise<void> {
    if (!preview?.canImport || busy) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onImport({ mode, entries: preview.entries });
    } catch (error) {
      setReplaceConfirmationOpen(false);
      setSubmitError({ error, fallbackKey: "tavernjsonimportsession.tavernJsonCouldNotBeImported" });
    } finally {
      setSubmitting(false);
    }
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
                <FieldLabel htmlFor="tavern-json-import-mode">{translateCopy("tavernjsonimportsession.importMode")}</FieldLabel>
                <NativeSelect
                  id="tavern-json-import-mode"
                  aria-label={translateCopy("tavernjsonimportsession.importMode")}
                  value={mode}
                  disabled={busy}
                  onChange={(event) => setMode(event.currentTarget.value as TavernJsonImportModeV1)}
                >
                  <NativeSelectOption value="append">{translateCopy("tavernjsonimportsession.appendToExistingEntries")}</NativeSelectOption>
                  <NativeSelectOption value="replace">{translateCopy("tavernjsonimportsession.replaceExistingEntries")}</NativeSelectOption>
                </NativeSelect>
                <FieldDescription>
                  {existingEntries.some(({ type }) => editorEntryKind(type).requiresScriptEditing)
                    ? translateCopy("tavernjsonimportsession.replacementDeletesExistingEntriesIncludingScripts")
                    : translateCopy("tavernjsonimportsession.replacementDeletesExistingWorldbookCharacterAndRegexEntriesOther")}</FieldDescription>
              </Field>
            ) : null}

            <Field>
              <FieldLabel htmlFor="tavern-json-import-file">{translateCopy("tavernjsonimportsession.selectTavernJsonFile")}</FieldLabel>
              <InputFeedback label={translateCopy("tavernjsonimportsession.tavernJsonFile")} message={renderedSourceError} descriptionId="tavern-json-source-error">
                <InputGroupInput
                  id="tavern-json-import-file"
                  className="c-entries-import__file"
                  type="file"
                  accept=".json,application/json"
                  aria-invalid={sourceError ? true : undefined}
                  aria-describedby={sourceError ? 'tavern-json-source-error' : undefined}
                  disabled={busy}
                  onChange={(event) => void readFile(event)}
                />
              </InputFeedback>
            </Field>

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
                      <span>{item.message}</span>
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
                      <span>{item.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {preview.canImport && warnings.length === 0 ? (
              <p className="c-workshop-notice" data-tone="success" role="status">{translateCopy("tavernjsonimportsession.readyToImport")}</p>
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
            <WorkshopModalClose asChild>
              <Button type="button" variant="outline" disabled={busy}>{translateCopy("tavernjsonimportsession.cancelImport")}</Button>
            </WorkshopModalClose>
            <Button
              type="button"
              disabled={busy || readingFile || source.length === 0 || sourceError !== null}
              onClick={createPreview}
            >
              {translateCopy("tavernjsonimportsession.previewConversionResults")}</Button>
          </>
        ) : (
          <>
            <WorkshopModalClose asChild>
              <Button type="button" variant="outline" disabled={busy}>{translateCopy("tavernjsonimportsession.cancelImport")}</Button>
            </WorkshopModalClose>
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
            {preview.canImport ? (
              <Button
                type="button"
                variant={mode === 'replace' ? 'destructive' : 'default'}
                disabled={busy}
                onClick={() => {
                  if (mode === 'replace') setReplaceConfirmationOpen(true);
                  else void submitImport();
                }}
              >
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
        onConfirm={() => void submitImport()}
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
    <WorkshopModal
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
    </WorkshopModal>
  );
}
