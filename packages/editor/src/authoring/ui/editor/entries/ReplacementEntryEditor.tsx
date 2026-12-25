'use client';
import { readJsonPath } from '@daoyuan/schema/json-pointer';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { replacementOwnerNeedsPin } from '@daoyuan/domain/mod-content/manifest';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Notice } from '@daoyuan/ui/notice';
import { SettingsToggleRow } from '@daoyuan/ui/settings-toggle-row';
import { RefreshCw } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import useSWR from 'swr';

import type {
  WorkshopAuthoringAssetsReadModelV1,
  EditorTextPosition,
  WorkshopAuthoringEntryReadModel,
  WorkshopAuthoringMode,
  WorkshopReplacementOriginalV1,
} from '@daoyuan/editor/authoring/domain';
import {
  draftReplacementEdits,
  draftReplacementEntry,
  evaluateDraftReplacement,
  withReplacementDefaultEnabled,
} from '@daoyuan/editor/domain/entry-replacements';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { normalizeDraftEntityContent, type WorkshopDraftReplacementEntry } from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntryKind,
  isWorkshopReplacementEntry,
  replacementDefaultEnabled,
  replacementLabel,
  type WorkshopEntityEntryKind,
} from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_TEXT_PATH, workshopEntryPatchFailurePointer, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { EntryDeleteDialog, useEntryDeletion } from './EntryDeletion';
import type { WorkshopEntryContentResourceKind } from '@daoyuan/domain/assets/entry-content';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { entryContentPathForPointer } from '../navigation';
import type { EntryEditorProps } from './entry-editor-props';
import { focusEntryField } from './focus-entry-field';
import { presentEntryFileMessage, readNativeEntryFile, type EntryFileMessage } from './native-entry-file';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
import { getEntry, updateEntry } from '../../api/entries';
import { getRelationsSection, saveRelationsSection } from '../../api/relations';
import { getReplacementOriginal } from '../../api/replacements';
import { authoringDataKeys } from '../../data-keys';
import { presentAuthoringFailureNotice, presentDraftSaveMessage } from '../../failures';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftScriptEditingEnabled,
  useDraftSection,
} from '../../state';
import { settleDraftCommand } from '../../state/unanswered-failures';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { retryRead } from '../data/retry-read';
import { useReplacementOwner } from './useReplacementOwner';
import { entryTypeLabel } from './kinds/presentation';
import { editorEntryForm } from './kinds';
import { EntryHead } from './EntryHead';
import { ReplacementDiff } from './ReplacementDiff';
import type { EditorFormEntry, EntryImageUpload } from './kinds/behavior';
import type { WorldbookFieldsHandle } from './kinds/EntryFields';
import { messages } from './messages';

type ReplacementEdit = Readonly<{ entry: WorkshopDraftReplacementEntry; ownerVersion?: string | undefined }>;

type ReplacementReadModel = WorkshopAuthoringEntryReadModel & Readonly<{ entry: WorkshopDraftReplacementEntry }>;

type ReplacementEntryEditorProps = Omit<
  EntryEditorProps,
  'initial' | 'closeAllRecursionPending' | 'onCloseAllRecursion'
> & Readonly<{ initial: ReplacementReadModel }>;

/**
 * A replacement of an existing built-in or package entry. It opens the exact
 * original of the chosen owner version in the ordinary form of its type with
 * the identifying fields locked, and stores the patch generated from the
 * author's edits. A stored patch that no longer applies is shown as such and
 * can start again from the original; it never becomes an addition.
 */
export const ReplacementEntryEditor = memo(function ReplacementEntryEditor({
  assets,
  editable: sectionEditable,
  initial,
  initialOwnerVersion,
  focusPointer,
  textPosition,
  onDeleted,
  onEntryCollectionMutationPendingChange,
  onUploadImage,
  variant = 'full',
  onPrevious,
  onNext,
  listNumber,
}: ReplacementEntryEditorProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { draftId, entryId } = initial;
  const { target, type: kind } = initial.entry;
  const scriptEditingEnabled = useDraftScriptEditingEnabled();
  const scriptLocked = editorEntryKind(kind).requiresScriptEditing && !scriptEditingEnabled;
  const editable = sectionEditable && !scriptLocked;
  const sectionId = `entry:${entryId}`;
  const owner = useReplacementOwner(draftId, target.packageId, locale);
  const { relations, declaredRange, baseline } = owner;
  const [chosenVersion, setChosenVersion] = useState<string | null>(initialOwnerVersion ?? null);
  // A candidate outside the dependency range is editable, but needs a new dependency.
  const coordinator = useDraftCoordinator();
  const adapter = useMemo(() => ({
    // The server stores only the entry. Keep the local baseline across a rebase
    // and compare just the persisted fields when confirming an uncertain save.
    equal: (a: ReplacementEdit, b: ReplacementEdit) => canonicalJsonEquals(a.entry, b.entry),
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getEntry(draftId, entryId));
      const ownerVersion = coordinator.getSectionSnapshot<ReplacementEdit>(sectionId)?.value.ownerVersion;
      if (!isWorkshopReplacementEntry(loaded.entry)) throw new TypeError('Expected a Draft replacement');
      return { revision: loaded.revision, value: { entry: loaded.entry, ownerVersion } };
    })),
    // The patch is checked against the original the author edited.
    save: ({ entry, ownerVersion }: ReplacementEdit, expectedRevision: number) => updateEntry({
      draftId,
      entryId,
      expectedRevision,
      ownerVersion: ownerVersion!,
      entry,
    }),
  }), [coordinator, draftId, entryId, sectionId]);
  const controller = useDraftSection<ReplacementEdit>(sectionId, {
    revision: initial.revision,
    value: { entry: initial.entry },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId,
    target: { kind: 'entry', identity: entryId, label: target.entryId },
    valueSchema: workshopDraftWebMcpValueSchemas.entryReplacement,
    // Agents change replacements with manage_entries, which checks the patch.
    editable: false,
    onTargetRemoved: () => onDeleted?.(entryId),
  });
  const { value: edit, generation, savedGeneration } = controller.snapshot;
  const value = edit.entry;
  const textPatch = 'textPatch' in value ? value.textPatch : undefined;
  const [preferLines, setPreferLines] = useState(true);
  const pendingEdit = generation !== savedGeneration;
  const ownerVersion = (pendingEdit ? edit.ownerVersion : null) ?? chosenVersion ?? textPatch?.baseVersion ?? owner.defaultVersion;
  const originalRead = useSWR(
    ownerVersion === null ? null : authoringDataKeys.replacementOriginal(target.packageId, target.entryId, ownerVersion),
    () => getReplacementOriginal(target, ownerVersion!),
    { revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  const originalError: unknown = originalRead.error;
  const original: WorkshopReplacementOriginalV1 | undefined = originalRead.data?.ownerVersion === ownerVersion
    && originalRead.data.kind === kind && canonicalJsonEquals(originalRead.data.target, target)
    ? originalRead.data
    : undefined;
  const assetIds = useMemo(() => new Set(assets.map(asset => asset.assetId)), [assets]);
  // Generating and evaluating an edit both hash the loaded original's body.
  const bodyHashes = useMemo(() => new Map<string, string>(), [original]);
  const evaluation = useMemo(() => (original
    ? evaluateDraftReplacement({ original, patch: value.patch, textPatch, assetIds }, bodyHashes)
    : null), [assetIds, bodyHashes, original, value.patch, textPatch]);
  const edited = evaluation?.ok ? evaluation.content : null;
  // The saved edit owns its mode. Until the body changes, switching modes
  // only sets a preference and leaves unrelated JSON operations intact.
  const bodyChanged = original && edited && 'worldbook' in edited
    && readJsonPath(original.content, WORKSHOP_TEXT_PATH) !== edited.worldbook.content;
  const byLine = bodyChanged ? !!textPatch : preferLines;
  const issues = useAuthoringFieldIssues({ area: 'entries', entryId });
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  const worldbookFieldsRef = useRef<WorldbookFieldsHandle>(null);
  const [dependencyPending, setDependencyPending] = useState(false);
  const [dependencyError, setDependencyError] = useState<unknown>(null);

  function updatePatch(edits: ReturnType<typeof draftReplacementEdits>) {
    if (original) controller.update({
      entry: draftReplacementEntry(kind, target, edits),
      ownerVersion: original.ownerVersion,
    });
  }

  function change(content: WorkshopEntryPatchJson) {
    if (original) updatePatch(draftReplacementEdits(original, content, byLine, bodyHashes));
  }

  function addOwnerDependency() {
    if (ownerVersion === null || dependencyPending) return;
    setDependencyPending(true);
    setDependencyError(null);
    settleDraftCommand(
      portStep(() => controller.structural('save_draft_relations', (expectedRevision) => runPromise(Effect.gen(function* () {
        const loaded = relations ?? (yield* awaitPort(getRelationsSection(draftId)));
        return yield* awaitPort(saveRelationsSection(draftId, expectedRevision, {
          dependencies: { ...loaded.dependencies, [target.packageId]: ownerVersion },
          conflicts: loaded.conflicts,
        }));
      })), ['relations'])).pipe(
        Effect.catch((error) => Effect.sync(() => { setDependencyError(error); })),
        Effect.ensuring(Effect.sync(() => { setDependencyPending(false); })),
      ),
      'save_draft_relations',
    );
  }

  const deletion = useEntryDeletion({
    draftId, entryId, controller, onDeleted, onPendingChange: onEntryCollectionMutationPendingChange,
  });

  const dependencyMissing = relations !== undefined && declaredRange === undefined;
  const exactOwnerPinRequired = declaredRange !== undefined
    && ownerVersion !== null
    && replacementOwnerNeedsPin(value, declaredRange);
  const reviewBaselineChanged = declaredRange !== undefined
    && ownerVersion !== null
    && ownerVersion !== baseline;
  const needsPin = reviewBaselineChanged || exactOwnerPinRequired;

  return (
    <article className="c-editor c-panel" aria-labelledby="entry-editor-title">
      <EntryHead
        entryId={entryId}
        type={kind}
        title={original
          ? replacementLabel(kind, original.content)
          : target.entryId}
        listNumber={listNumber}
        onPrevious={onPrevious}
        onNext={onNext}
        replacement={{
          sourceLabel: owner.label,
          sourceId: target.packageId,
          targetId: target.entryId,
          versions: owner.versions,
          version: ownerVersion,
          versionDisabled: pendingEdit || owner.versions.length === 0,
          onVersionChange: setChosenVersion,
        }}
        deleteDisabled={!sectionEditable || deletion.deleting}
        onDelete={deletion.requestDelete}
        menuRef={deletion.menuRef}
        feedback={<FeedbackHint label={translateCopy('entryeditor.entrySave')} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />}
      />

      {issues.length > 0 ? (
        <Notice
          role="status"
          title={hasErrors ? translateCopy('entryeditor.currentEntryIssues') : translateCopy('entryeditor.entryNotices')}
          tone={hasErrors ? 'error' : 'warning'}
        >
          <ul className="c-entries-issues">
            {issues.map((issue, index) => <li key={`${index}:${issue.message}`}>{issue.message}</li>)}
          </ul>
        </Notice>
      ) : null}

      {scriptLocked && sectionEditable ? (
        <Notice role="status" tone="info">{translateCopy('entryeditor.scriptEditingUnavailable')}</Notice>
      ) : null}

      {editable && (dependencyMissing || needsPin) ? (
        <Notice
          action={(
            <Button type="button" size="sm" variant="outline" disabled={dependencyPending || ownerVersion === null} onClick={addOwnerDependency}>
              {dependencyPending ? <LoadingIcon data-icon="inline-start" /> : null}
              {dependencyPending ? translateCopy('replacemententry.addingDependency') : translateCopy(
                needsPin
                  ? exactOwnerPinRequired
                    ? 'replacemententry.exactOwnerPinAction'
                    : 'replacemententry.reviewBaselineAction'
                  : 'replacemententry.addDependency',
              )}
            </Button>
          )}
          role="status"
          title={translateCopy(
            exactOwnerPinRequired
              ? 'replacemententry.exactOwnerPinTitle'
              : reviewBaselineChanged
                ? 'replacemententry.reviewBaselineTitle'
                : 'replacemententry.dependencyMissingTitle',
          )}
          tone="warning"
        >
          {needsPin ? (
            <>
              {translateCopy(
                exactOwnerPinRequired
                  ? 'replacemententry.exactOwnerPin'
                  : 'replacemententry.reviewBaseline',
                { value1: target.packageId, value2: ownerVersion },
              )}
              <HelpHint label={translateCopy('replacemententry.pinWhy')} size="compact">
                {translateCopy(
                  exactOwnerPinRequired
                    ? 'replacemententry.exactOwnerPinHelp'
                    : 'replacemententry.reviewBaselineHelp',
                )}
              </HelpHint>
            </>
          )
            : translateCopy('replacemententry.dependencyMissing', { value1: target.packageId })}
          {dependencyError !== null ? (
            <p role="alert">{presentAuthoringFailureNotice({ error: dependencyError, fallbackKey: 'replacemententry.dependencyFailed' }, messages, locale)}</p>
          ) : null}
          {dependencyError !== null ? <AuthoringFailureReport error={dependencyError} operation="updateRelations" /> : null}
        </Notice>
      ) : null}

      {editable && owner.declarations.error ? (
        <Notice
          action={(
            <Button type="button" size="sm" variant="outline" onClick={() => { retryRead(() => owner.declarations.mutate()); }}>
              {translateCopy('replacemententry.retry')}
            </Button>
          )}
          role="alert"
          title={translateCopy('replacemententry.dependenciesUnavailable')}
          tone="warning"
        >
          {presentAuthoringFailureNotice({ error: owner.declarations.error, fallbackKey: 'replacemententry.dependenciesUnavailable' }, messages, locale)}
          <AuthoringFailureReport error={owner.declarations.error} operation="get_editor_relations" />
        </Notice>
      ) : null}

      {owner.search.error ? (
        <Notice
          action={(
            <Button type="button" size="sm" variant="outline" onClick={() => { retryRead(() => owner.search.mutate()); }}>
              {translateCopy('replacemententry.retry')}
            </Button>
          )}
          role="alert"
          title={translateCopy('replacemententry.versionsUnavailable')}
          tone="warning"
        >
          {presentAuthoringFailureNotice({ error: owner.search.error, fallbackKey: 'replacemententry.versionsUnavailable' }, messages, locale)}
          <AuthoringFailureReport error={owner.search.error} operation="list_targets" />
        </Notice>
      ) : owner.versions.length === 0 && !owner.search.isLoading ? (
        <Notice role="status" tone="warning">{translateCopy('replacemententry.noVersions')}</Notice>
      ) : null}

      {ownerVersion !== null && !original ? (
        originalError || originalRead.data ? (
          <Notice
            action={(
              <Button type="button" size="sm" variant="outline" onClick={() => { retryRead(() => originalRead.mutate()); }}>
                {translateCopy('replacemententry.retry')}
              </Button>
            )}
            role="alert"
            title={translateCopy('replacemententry.originalUnavailable')}
            tone="error"
          >
            {presentAuthoringFailureNotice({ error: originalError, fallbackKey: 'replacemententry.originalUnavailable' }, messages, locale)}
            <AuthoringFailureReport error={originalError} operation="get_replacement_original" />
          </Notice>
        ) : <p role="status">{translateCopy('replacemententry.loadingOriginal')}</p>
      ) : null}

      {original && evaluation && !evaluation.ok ? (
        <Notice
          action={editable ? (
            <Button type="button" size="sm" variant="outline" onClick={() => updatePatch({ patch: [] })}>
              {translateCopy('replacemententry.recreate')}
            </Button>
          ) : undefined}
          role="alert"
          title={translateCopy('replacemententry.patchFailedTitle')}
          tone="error"
        >
          {evaluation.failure.reason === 'text-base-mismatch'
            ? translateCopy('replacemententry.textMismatch', { version: evaluation.failure.baseVersion })
            : translateCopy('replacemententry.patchFailed', { value1: target.packageId, value2: original.ownerVersion })}
          {' '}<code className="c-mono">{workshopEntryPatchFailurePointer(evaluation.failure) || '/'}</code>
        </Notice>
      ) : null}

      {original && edited !== null ? (
        <>
          {isWorkshopEntityEntryKind(kind) ? (
            <SettingsToggleRow
              label={translateCopy('replacemententry.byLine')}
              description={translateCopy('replacemententry.byLineHelp')}
              checked={byLine}
              disabled={!editable}
              onCheckedChange={(checked) => {
                setPreferLines(checked);
                if (bodyChanged) updatePatch(draftReplacementEdits(original, edited, checked, bodyHashes));
              }}
            />
          ) : null}
          <ReplacementDiff
            kind={kind}
            original={original.content}
            edited={edited}
            ownerVersion={original.ownerVersion}
            hasEdits={!!value.patch?.length || !!textPatch}
            editable={editable}
            onChange={change}
            onRevertAll={() => updatePatch({ patch: [] })}
          />
          {isWorkshopEntityEntryKind(kind) && 'worldbook' in edited ? (
            <ReplacementEntityFields
              kind={kind}
              original={original.content}
              edited={edited}
              change={change}
              editable={editable}
              entryId={entryId}
              variant={variant}
              assets={assets}
              onUploadImage={onUploadImage}
              flush={controller.flush}
              focusPointer={focusPointer}
              textPosition={textPosition}
              worldbookFieldsRef={worldbookFieldsRef}
            />
          ) : isWorkshopEntryResourceKind(kind) ? (
            <ReplacementResourceFields
              kind={kind}
              edited={edited}
              change={change}
              editable={editable}
              idPrefix={`entry-${entryId}`}
            />
          ) : null}
        </>
      ) : null}

      <EntryDeleteDialog {...deletion.dialog} />
    </article>
  );
});

/**
 * The ordinary entity form on the edited form of the target. The target's
 * images retain their published URLs as the author edits metadata and order.
 */
function ReplacementEntityFields({
  kind,
  original,
  edited,
  change,
  editable,
  entryId,
  variant,
  assets,
  onUploadImage,
  flush,
  worldbookFieldsRef,
  focusPointer,
  textPosition,
}: Readonly<{
  kind: WorkshopEntityEntryKind;
  original: WorkshopEntryPatchJson;
  edited: EditorFormEntry['content'];
  change: (content: WorkshopEntryPatchJson) => void;
  editable: boolean;
  entryId: string;
  variant: WorkshopAuthoringMode;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  onUploadImage: EntryImageUpload;
  flush: () => Promise<void>;
  focusPointer: string | null;
  textPosition: EditorTextPosition | null;
  worldbookFieldsRef: RefObject<WorldbookFieldsHandle | null>;
}>) {
  const translateCopy = useTranslations(messages);
  const Form = editorEntryForm(kind);
  const retained = edited.images.filter((image) => 'url' in image);
  const formEntry: EditorFormEntry = { type: kind, operation: 'add', content: edited };
  const focusTargetId = focusPointer
    ? Form.fieldId(formEntry, `entry-${entryId}`, entryContentPathForPointer(focusPointer))
    : null;
  useEffect(() => {
    if (!focusTargetId) return;
    const frame = window.requestAnimationFrame(() => {
      focusEntryField(`entry-${entryId}`, focusTargetId, textPosition, worldbookFieldsRef);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entryId, focusTargetId, textPosition, worldbookFieldsRef]);
  const originalEntry: EditorFormEntry = { type: kind, operation: 'add', content: original as EditorFormEntry['content'] };
  return (
    <>
      {retained.length > 0 ? (
        <p className="c-entries-editor__note">{translateCopy(retained.length === 1 ? 'replacemententry.retainedImagesOne' : 'replacemententry.retainedImages', { value1: retained.length })}</p>
      ) : null}
      <Form.Fields
        entry={formEntry}
        update={(next) => change(normalizeDraftEntityContent(next.content))}
        flush={flush}
        editable={editable}
        idPrefix={`entry-${entryId}`}
        variant={variant}
        assets={assets}
        onUploadImage={onUploadImage}
        worldbookFieldsRef={worldbookFieldsRef}
        identityLocked
        originalWorldbook={originalEntry.content.worldbook}
      />
    </>
  );
}

/**
 * A Regex/script replacement: the locked name, the default switch and a
 * content change from an exported entry of the same kind, whose identity is
 * kept from the original.
 */
function ReplacementResourceFields({
  kind,
  edited,
  change,
  editable,
  idPrefix,
}: Readonly<{
  kind: WorkshopEntryContentResourceKind;
  edited: WorkshopEntryPatchJson;
  change: (content: WorkshopEntryPatchJson) => void;
  editable: boolean;
  idPrefix: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'reading' | 'changed'>('idle');
  const [fileMessage, setFileMessage] = useState<EntryFileMessage | null>(null);
  const kindLabel = entryTypeLabel(kind, locale);

  function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      setFileMessage(null);
      setStatus('reading');
      const chosen = yield* readNativeEntryFile(file, kind);
      if (!chosen.ok) {
        setFileMessage(chosen.message);
        setStatus('idle');
        return;
      }
      change(chosen.candidate.content);
      setStatus('changed');
    }));
  }

  return (
    <div className="c-entries-entity">
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-name`}>{translateCopy('resourceentry.name')}</FieldLabel>
        <Input id={`${idPrefix}-name`} value={replacementLabel(kind, edited)} disabled readOnly />
      </Field>
      <SettingsToggleRow
        id={`${idPrefix}-enabled`}
        label={translateCopy('resourceentry.enabledByDefault')}
        checked={replacementDefaultEnabled(kind, edited)}
        disabled={!editable}
        onCheckedChange={(enabled) => change(withReplacementDefaultEnabled(kind, edited, enabled))}
      />
      <section className="c-panel c-entries-resource" aria-labelledby={`${idPrefix}-content`} aria-busy={status === 'reading'}>
        <div className="c-entries-resource__head">
          <h4 id={`${idPrefix}-content`}>{translateCopy('replacemententry.content')}</h4>
          <div className="c-entries-resource__actions">
            <label htmlFor={`${idPrefix}-replace`} className="sr-only">{translateCopy('resourceentry.replaceResource')}</label>
            <input
              ref={fileInputRef}
              id={`${idPrefix}-replace`}
              type="file"
              accept=".json,application/json"
              hidden
              disabled={!editable || status === 'reading'}
              onChange={(event) => void readFile(event)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || status === 'reading'}
              aria-describedby={`${idPrefix}-replace-help`}
              onClick={() => fileInputRef.current?.click()}
            >
              {status === 'reading' ? <LoadingIcon /> : <RefreshCw aria-hidden="true" />}
              {translateCopy('resourceentry.chooseReplacementFile')}
            </Button>
            {fileMessage ? (
              <FeedbackHint label={translateCopy('resourceentry.replaceResource')} message={presentEntryFileMessage(fileMessage, locale)} />
            ) : null}
          </div>
        </div>
        <p className="c-entries-resource__help" id={`${idPrefix}-replace-help`}>
          {translateCopy('replacemententry.replaceContentHelp', { value1: kindLabel })}
        </p>
        {status === 'changed' ? (
          <p className="c-entries-resource__result c-feedback-text" data-tone="success" role="status">
            {translateCopy('replacemententry.contentChanged')}
          </p>
        ) : null}
      </section>
      <details className="c-disclosure c-disclosure--boxed c-entries-json">
        <summary>{translateCopy('replacemententry.viewEdited')}</summary>
        <pre className="c-mono">{JSON.stringify(edited, null, 2)}</pre>
      </details>
    </div>
  );
}
