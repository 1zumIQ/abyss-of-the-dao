'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { Check, ChevronRight, RefreshCw } from 'lucide-react';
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
import { FieldLabel, Section, Tip, TipText } from './kinds/field-ui';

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

  const titleId = `${idPrefix}-resource`;
  return (
    <>
      <Section title={translateCopy('fields.resourceEntry')}>
        <div className="v2-grid-2">
          <div className="v2-field">
            <FieldLabel label={translateCopy('resourceentry.name')} htmlFor={`${idPrefix}-name`} />
            <Input
              id={`${idPrefix}-name`}
              value={entry.name}
              title={entry.name || undefined}
              {...codePointLimit(editorEntryKind(entry.type).labelMaxLength)}
              disabled={!editable}
              onChange={(event) => update({ ...entry, name: event.currentTarget.value })}
            />
          </div>
        </div>
      </Section>
      <Section title={translateCopy('fields.resourceBehavior')}>
        <div className="v2-switches" data-cells="1">
          <Tip
            content={(
              <TipText title={translateCopy('resourceentry.enabledByDefault')}>
                <span>{translateCopy('fields.resourceEnabledTip')}</span>
              </TipText>
            )}
          >
            <div className="v2-switch-cell">
              <SettingsToggleRow
                id={`${idPrefix}-enabled`}
                label={translateCopy('resourceentry.enabledByDefault')}
                checked={entry.enabled}
                disabled={!editable}
                onCheckedChange={(enabled) => update({ ...entry, enabled })}
              />
            </div>
          </Tip>
        </div>
      </Section>

      <section className="v2-sec c-entries-resource" aria-labelledby={titleId} aria-busy={replacing}>
        <div className="v2-sec__head">
          <h4 id={titleId}>{translateCopy('resourceentry.resource')}</h4>
          <HelpHint label={translateCopy('resourceentry.resource')} size="compact">
            {translateCopy('resourceentry.replaceHelp', { value1: kindLabel })}
          </HelpHint>
          <div className="v2-sec__aside c-entries-resource__actions">
            <label htmlFor={`${idPrefix}-replace`} className="sr-only">{translateCopy('resourceentry.replaceResource')}</label>
            <input
              ref={fileInputRef}
              id={`${idPrefix}-replace`}
              type="file"
              accept=".json,application/json"
              hidden
              disabled={!editable || replacing}
              onChange={(event) => void replaceFromFile(event)}
            />
            {renderedReplaceMessage ? <FeedbackHint
              label={translateCopy('resourceentry.replaceResource')}
              message={renderedReplaceMessage}
            >
              {replaceFailureDetails ? <FailureDetails {...replaceFailureDetails} /> : null}
            </FeedbackHint> : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || replacing}
              onClick={() => fileInputRef.current?.click()}
            >
              {replacing ? <LoadingIcon /> : <RefreshCw aria-hidden="true" />}
              {replacing ? translateCopy('resourceentry.replacing') : translateCopy('resourceentry.chooseReplacementFile')}
            </Button>
          </div>
        </div>
        <dl className="c-entries-resource__facts v2-grid-4">
          <div className="v2-field">
            <dt className="v2-label">{translateCopy('resourceentry.source')}</dt>
            <dd>{entry.source.kind === 'inherited_release'
              ? translateCopy('resourceentry.inheritedFromRelease')
              : translateCopy('resourceentry.uploadedForThisDraft')}</dd>
          </div>
          <div className="v2-field">
            <dt className="v2-label">{translateCopy('resourceentry.contentHash')}</dt>
            <dd>
              <Tip content={<code>{entry.source.blobId}</code>}>
                <code className="c-mono" tabIndex={0}>{shortBlobId(entry.source.blobId)}</code>
              </Tip>
            </dd>
          </div>
          <div className="v2-field">
            <dt className="v2-label">{translateCopy('resourceentry.size')}</dt>
            <dd>{translateCopy('resourceentry.sizeKib', {
              value1: (entry.source.byteLength / KIB).toLocaleString(locale, { maximumFractionDigits: 1 }),
            })}</dd>
          </div>
        </dl>
        {replaceOutcome !== null ? (
          <p className="c-entries-resource__result c-feedback-text" data-tone="success" role="status">
            <Check aria-hidden="true" />
            <span>{replaceOutcome === 'unchanged' ? translateCopy('resourceentry.unchanged') : translateCopy('resourceentry.replaced')}</span>
          </p>
        ) : null}
      </section>

      <EntrySourceView key={entry.source.blobId} draftId={draftId} entryId={entryId} />
    </>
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
  const [open, setOpen] = useState(false);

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
    <section className="v2-sec v2-sec--advanced">
      <details
        className="v2-advanced c-entries-json"
        onToggle={(event) => {
          const opened = event.currentTarget.open;
          setOpen(opened);
          if (opened && source.state === 'idle') fetchSource();
        }}
      >
        <summary className="v2-disclosure" data-state={open ? 'open' : 'closed'}>
          <ChevronRight aria-hidden="true" />
          <b>{translateCopy('resourceentry.viewSource')}</b>
        </summary>
        <div className="v2-advanced__body">
          {source.state === 'loading' ? <p className="v2-hint" role="status">{translateCopy('resourceentry.loadingSource')}</p> : null}
          {source.state === 'failed' ? (
            <div role="alert">
              <p>{presentAuthoringFailureNotice({ error: source.error, fallbackKey: 'resourceentry.sourceUnavailable' }, messages, locale)}</p>
              <Button type="button" size="sm" variant="outline" onClick={fetchSource}>
                {translateCopy('resourceentry.retryLoadingSource')}
              </Button>
            </div>
          ) : null}
          {source.state === 'loaded' ? <pre className="c-mono">{source.json}</pre> : null}
        </div>
      </details>
    </section>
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
