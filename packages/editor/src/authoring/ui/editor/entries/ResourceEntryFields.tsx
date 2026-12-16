'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { Check, RefreshCw } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';

import type { WorkshopEntryResourceReference } from '@daoyuan/domain/entry-content/resource';
import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@daoyuan/domain/mod-content';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';
import { presentFindingCode, type FindingPresentation } from '@daoyuan/rules/findings/presentation';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { getEntrySource } from '../../api/entries';
import { entryContentNativeJson, type EntryContentImportCandidate } from '../../api/entry-content-upload';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { messages } from './messages';
import { entryTypeLabel } from './kinds';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en> | { finding: FindingPresentation };

const KIB = 1024;

export type ResourceReplacementOutcome = 'attached' | 'unchanged';

export interface ResourceEntryFieldsProps {
  entry: WorkshopEntryResourceReference;
  draftId: string;
  entryId: string;
  idPrefix: string;
  editable: boolean;
  scriptEditingEnabled: boolean;
  update: (entry: WorkshopEntryResourceReference) => void;
  /** Uploads one native entry of the entry's kind and attaches it as its resource. */
  replace: (nativeJson: string) => Promise<ResourceReplacementOutcome>;
}

/** The short form of a resource's content hash shown to authors. */
function shortBlobId(blobId: string): string {
  return blobId.slice('sha256:'.length, 'sha256:'.length + 12);
}

/**
 * A Regex/script entry: editable name and default switch, its resource and a
 * replacement control. Its content is read-only; it changes only by replacing
 * the resource with another exported entry of the same kind.
 */
export function ResourceEntryFields({
  entry,
  draftId,
  entryId,
  idPrefix,
  editable,
  scriptEditingEnabled,
  update,
  replace,
}: ResourceEntryFieldsProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const kindLabel = entryTypeLabel(entry.type, locale);
  const [replacing, setReplacing] = useState(false);
  const [replaceMessage, setReplaceMessage] = useState<FailureMessage | null>(null);
  const [replaceOutcome, setReplaceOutcome] = useState<ResourceReplacementOutcome | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const renderedReplaceMessage = replaceMessage && 'finding' in replaceMessage
    ? presentFindingCode(replaceMessage.finding, locale)
    : presentAuthoringFailureNotice(replaceMessage, messages, locale);
  const replaceFailureDetails = replaceMessage !== null && 'error' in replaceMessage
    ? workshopAuthoringFailureDetails(replaceMessage.error, 'attach_entry_content')
    : null;

  function replaceFromFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || replacing) return;
      setReplaceMessage(null);
      setReplaceOutcome(null);
      if (file.size > WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes) {
        setReplaceMessage({ messageKey: 'tavernjsonimportsession.theSelectedTavernJsonExceedsThe16MibImport' });
        return;
      }
      setReplacing(true);
      yield* Effect.gen(function* () {
        const decoded = yield* Effect.result(readEntryFile(file));
        if (Result.isFailure(decoded)) {
          setReplaceMessage({ messageKey: "resourceentry.replaceFileUnreadable" });
          return;
        }
        const text = decoded.success;
        const preview = parseTavernJsonImport(text, { mode: 'append', existingEntries: [], scriptEditingEnabled });
        const [candidate] = preview.entries;
        if (!preview.canImport || preview.entries.length !== 1 || candidate?.type !== entry.type) {
          const limit = preview.issues.find(({ code, diagnosticCode }) => (
            code === 'entry-too-large' || diagnosticCode === 'string-too-large'
          ));
          setReplaceMessage(limit
            ? { finding: { code: limit.diagnosticCode ?? limit.code, parameters: limit.presentationParameters } }
            : { messageKey: 'resourceentry.replaceNeedsOneEntry' });
          return;
        }
        setReplaceOutcome((yield* awaitPort(replace(entryContentNativeJson(candidate as EntryContentImportCandidate)))));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setReplaceMessage({ error, fallbackKey: "resourceentry.replaceFailed" });
        })),
        Effect.ensuring(Effect.sync(() => { setReplacing(false); })),
      );
    }));
  }

  return (
    <div className="c-entries-entity">
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-name`}>{translateCopy("resourceentry.name")}</FieldLabel>
        <Input
          id={`${idPrefix}-name`}
          value={entry.name}
          {...codePointLimit(editorEntryKind(entry.type).labelMaxLength)}
          disabled={!editable}
          onChange={(event) => update({ ...entry, name: event.currentTarget.value })}
        />
      </Field>
      <SettingsToggleRow
        id={`${idPrefix}-enabled`}
        label={translateCopy("resourceentry.enabledByDefault")}
        checked={entry.enabled}
        disabled={!editable}
        onCheckedChange={(enabled) => update({ ...entry, enabled })}
      />

      <section className="c-panel c-entries-resource" aria-labelledby={`${idPrefix}-resource`} aria-busy={replacing}>
        <div className="c-entries-resource__head">
          <h4 id={`${idPrefix}-resource`}>{translateCopy("resourceentry.resource")}</h4>
          <div className="c-entries-resource__actions">
            <label htmlFor={`${idPrefix}-replace`} className="sr-only">{translateCopy("resourceentry.replaceResource")}</label>
            <input
              ref={fileInputRef}
              id={`${idPrefix}-replace`}
              type="file"
              accept=".json,application/json"
              hidden
              disabled={!editable || replacing}
              onChange={(event) => void replaceFromFile(event)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || replacing}
              aria-describedby={`${idPrefix}-replace-help`}
              onClick={() => fileInputRef.current?.click()}
            >
              {replacing ? <LoadingIcon /> : <RefreshCw aria-hidden="true" />}
              {replacing ? translateCopy("resourceentry.replacing") : translateCopy("resourceentry.chooseReplacementFile")}
            </Button>
            {renderedReplaceMessage ? <FeedbackHint
              label={translateCopy("resourceentry.replaceResource")}
              message={renderedReplaceMessage}
            >
              {replaceFailureDetails ? <FailureDetails {...replaceFailureDetails} /> : null}
            </FeedbackHint> : null}
          </div>
        </div>
        <dl className="c-entries-resource__facts">
          <div>
            <dt>{translateCopy("resourceentry.source")}</dt>
            <dd>{entry.source.kind === 'inherited_release'
              ? translateCopy("resourceentry.inheritedFromRelease")
              : translateCopy("resourceentry.uploadedForThisDraft")}</dd>
          </div>
          <div>
            <dt>{translateCopy("resourceentry.contentHash")}</dt>
            <dd><code className="c-mono" title={entry.source.blobId}>{shortBlobId(entry.source.blobId)}</code></dd>
          </div>
          <div>
            <dt>{translateCopy("resourceentry.size")}</dt>
            <dd>{translateCopy("resourceentry.sizeKib", {
              value1: (entry.source.byteLength / KIB).toLocaleString(locale, { maximumFractionDigits: 1 }),
            })}</dd>
          </div>
        </dl>
        <p className="c-entries-resource__help" id={`${idPrefix}-replace-help`}>{translateCopy("resourceentry.replaceHelp", { value1: kindLabel })}</p>
        {replaceOutcome !== null ? (
          <p className="c-entries-resource__result c-feedback-text" data-tone="success" role="status">
            <Check aria-hidden="true" />
            <span>{replaceOutcome === 'unchanged' ? translateCopy("resourceentry.unchanged") : translateCopy("resourceentry.replaced")}</span>
          </p>
        ) : null}
      </section>

      <EntrySourceView key={entry.source.blobId} draftId={draftId} entryId={entryId} />
    </div>
  );
}

type SourceState =
  | Readonly<{ state: 'idle' | 'loading' }>
  | Readonly<{ state: 'loaded'; json: string }>
  | Readonly<{ state: 'failed'; error: unknown }>;

/** The resource's native source, read only when the author opens it. */
function EntrySourceView({ draftId, entryId }: Readonly<{ draftId: string; entryId: string }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [source, setSource] = useState<SourceState>({ state: 'idle' });

  function fetchSource(): void {
    setSource({ state: 'loading' });
    fork(portStep(() => getEntrySource(draftId, entryId)).pipe(
      Effect.flatMap((loaded) => Effect.sync(() => {
        setSource({ state: 'loaded', json: JSON.stringify(loaded.entry, null, 2) });
      })),
      Effect.catch((error: unknown) => Effect.sync(() => { setSource({ state: 'failed', error }); })),
    ));
  }

  return (
    <details
      className="c-disclosure c-disclosure--boxed c-entries-json"
      onToggle={(event) => {
        if (event.currentTarget.open && source.state === 'idle') fetchSource();
      }}
    >
      <summary>{translateCopy("resourceentry.viewSource")}</summary>
      {source.state === 'loading' ? <p role="status">{translateCopy("resourceentry.loadingSource")}</p> : null}
      {source.state === 'failed' ? (
        <div role="alert">
          <p>{presentAuthoringFailureNotice({ error: source.error, fallbackKey: "resourceentry.sourceUnavailable" }, messages, locale)}</p>
          <Button type="button" size="sm" variant="outline" onClick={fetchSource}>
            {translateCopy("resourceentry.retryLoadingSource")}
          </Button>
        </div>
      ) : null}
      {source.state === 'loaded' ? <pre className="c-mono">{source.json}</pre> : null}
    </details>
  );
}

export function readEntryFile(file: File) {
  return portStep(() => file.arrayBuffer()).pipe(
    Effect.flatMap(buffer => Effect.try({
      try: () => new TextDecoder('utf-8', { fatal: true }).decode(buffer),
      catch: cause => cause,
    })),
  );
}
