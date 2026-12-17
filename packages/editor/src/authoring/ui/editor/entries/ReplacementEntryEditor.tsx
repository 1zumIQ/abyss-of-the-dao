'use client';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { replacementOwnerVersion } from '@daoyuan/domain/mod-content/manifest';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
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
  draftReplacementPatch,
  evaluateDraftReplacement,
  replacementDefaultEnabled,
  withReplacementDefaultEnabled,
  type DraftReplacementFailure,
} from '@daoyuan/editor/domain/entry-replacements';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';
import { normalizeDraftEntityContent, type WorkshopDraftReplacementEntry, type WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  requiresExactReplacementOwner,
  workshopEntryLabel,
  type WorkshopEntityEntryKind,
  type WorkshopEntryFactSource,
} from '@daoyuan/domain/entry-content/facts';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS } from '@daoyuan/domain/mod-content';
import { EntryDeleteDialog, useEntryDeletion } from './EntryDeletion';
import { readEntryFile } from './ResourceEntryFields';
import { entryContentPathForPointer, focusEditorElement } from '../navigation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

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
import { useRegistryTargetSearch } from '../data/relations-data';
import { retryRead } from '../data/retry-read';
import { CharacterDependencyNotice, useDraftRelations } from './CharacterDependencyNotice';
import { editorEntryForm, entryTypeLabel } from './kinds';
import type { EditorEntityEntry } from './kinds/behavior';
import type { WorldbookFieldsHandle } from './kinds/EntryFields';
import { messages } from './messages';

type ReplacementEdit = Readonly<{ entry: WorkshopDraftReplacementEntry; ownerVersion?: string | undefined }>;

type ReplacementReadModel = WorkshopAuthoringEntryReadModel & Readonly<{ entry: WorkshopDraftReplacementEntry }>;

export interface ReplacementEntryEditorProps {
  focusPointer?: string | null;
  textPosition?: EditorTextPosition | null;
  initialOwnerVersion?: string;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  editable: boolean;
  initial: ReplacementReadModel;
  onDeleted?: (entryId: string) => void;
  onEntryCollectionMutationPendingChange?: (pending: boolean) => void;
  onUploadImage: (file: File, onProgress: (percentage: number) => void) => Promise<string>;
  variant?: WorkshopAuthoringMode;
}

/** The published versions of the target's owner, highest first, from the public directory. */
function useOwnerVersions(ownerId: string) {
  const search = useRegistryTargetSearch(ownerId);
  const target = search.normalizedQuery === ownerId
    ? search.data?.find((candidate) => candidate.targetId === ownerId)
    : undefined;
  return { versions: target?.availableVersions ?? [], search };
}

function patchImages(content: WorkshopEntryPatchJson | null): readonly WorkshopEntryPatchJson[] {
  if (content === null || typeof content !== 'object' || Array.isArray(content)) return [];
  const images = content.images;
  return Array.isArray(images) ? images : [];
}

function isPublishedImage(image: WorkshopEntryPatchJson): boolean {
  return typeof image === 'object' && image !== null && !Array.isArray(image) && typeof image.url === 'string';
}

/** One line per patch operation: what the author changed of the original. */
function patchSummary(patch: WorkshopDraftReplacementEntry['patch']): string {
  return patch.map((operation) => {
    const value = 'value' in operation ? ` ${JSON.stringify(operation.value)}` : '';
    const from = 'from' in operation ? ` ← ${operation.from}` : '';
    const line = `${operation.op} ${operation.path || '/'}${from}${value}`;
    return line.length > 240 ? `${line.slice(0, 239)}…` : line;
  }).join('\n');
}

function failurePointer(failure: DraftReplacementFailure): string {
  if ('issues' in failure) return failure.issues[0]?.pointer ?? '';
  return failure.pointer;
}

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
  focusPointer = null,
  textPosition = null,
  onDeleted,
  onEntryCollectionMutationPendingChange,
  onUploadImage,
  variant = 'full',
}: ReplacementEntryEditorProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { draftId, entryId } = initial;
  const { target, type: kind } = initial.entry;
  const scriptEditingEnabled = useDraftScriptEditingEnabled();
  const scriptLocked = editorEntryKind(kind).requiresScriptEditing && !scriptEditingEnabled;
  const editable = sectionEditable && !scriptLocked;
  const sectionId = `entry:${entryId}`;
  const owner = useOwnerVersions(target.packageId);
  const { relations } = useDraftRelations(draftId);
  const [chosenVersion, setChosenVersion] = useState<string | null>(initialOwnerVersion ?? null);
  const declaredRange = relations?.dependencies[target.packageId];
  const baseline = replacementOwnerVersion(owner.versions, declaredRange);
  // A candidate outside the dependency range is editable, but needs a new dependency.
  const coordinator = useDraftCoordinator();
  const adapter = useMemo(() => ({
    // The server stores only the entry. Keep the local baseline across a rebase
    // and compare just the persisted fields when confirming an uncertain save.
    equal: (a: ReplacementEdit, b: ReplacementEdit) => canonicalJsonEquals(a.entry, b.entry),
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getEntry(draftId, entryId));
      const ownerVersion = coordinator.getSectionSnapshot<ReplacementEdit>(sectionId)?.value.ownerVersion;
      return { revision: loaded.revision, value: { entry: loaded.entry as WorkshopDraftReplacementEntry, ownerVersion } };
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
  const pendingEdit = generation !== savedGeneration;
  const ownerVersion = (pendingEdit ? edit.ownerVersion : null) ?? chosenVersion ?? baseline ?? owner.versions[0] ?? null;
  const originalRead = useSWR(
    ownerVersion === null ? null : authoringDataKeys.replacementOriginal(target.packageId, target.entryId, ownerVersion),
    () => getReplacementOriginal(target, ownerVersion!),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  const original: WorkshopReplacementOriginalV1 | undefined = originalRead.data?.ownerVersion === ownerVersion
    ? originalRead.data
    : undefined;
  const assetIds = useMemo(() => new Set(assets.map((asset) => asset.assetId)), [assets]);
  const evaluation = useMemo(() => (original
    ? evaluateDraftReplacement({ original, patch: value.patch, assetIds })
    : null), [assetIds, original, value.patch]);
  const edited = evaluation?.ok ? evaluation.content : null;
  const issues = useAuthoringFieldIssues({ area: 'entries', entryId });
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  const worldbookFieldsRef = useRef<WorldbookFieldsHandle>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const [dependencyPending, setDependencyPending] = useState(false);
  const [dependencyError, setDependencyError] = useState<unknown>(null);

  function updatePatch(patch: WorkshopDraftReplacementEntry['patch']) {
    if (original) controller.update({ entry: { ...value, patch }, ownerVersion: original.ownerVersion });
  }

  function change(content: WorkshopEntryPatchJson) {
    if (original) updatePatch(draftReplacementPatch(original, content));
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

  const deleteEntryNow = useEntryDeletion({
    draftId, entryId, controller, onDeleted, onPendingChange: onEntryCollectionMutationPendingChange,
  });

  function removeEntry() {
    if (deleting) return;
    setDeleting(true);
    settleDraftCommand(
      Effect.gen(function* () {
        yield* awaitPort(deleteEntryNow());
        setDeleteOpen(false);
      }).pipe(Effect.ensuring(Effect.sync(() => {
        setDeleting(false);
      }))),
      'delete_draft_entry',
    );
  }

  const dependencyMissing = relations !== undefined && declaredRange === undefined;
  const needsPin = declaredRange !== undefined && ownerVersion !== null
    && (ownerVersion !== baseline || (requiresExactReplacementOwner(value) && declaredRange !== ownerVersion));

  return (
    <article className="c-entries-editor c-panel" aria-labelledby="entry-editor-title">
      <header className="c-entries-editor__head">
        <div className="c-entries-editor__title">
          <div className="c-entries-editor__title-row">
            <h3 id="entry-editor-title" tabIndex={-1} title={target.entryId}>
              {translateCopy('replacemententry.title', { value1: original
                ? workshopEntryLabel({ type: kind, operation: 'add', content: original.content } as unknown as WorkshopEntryFactSource)
                : target.entryId })}
            </h3>
            <Badge variant="outline">{entryTypeLabel(kind, locale)}</Badge>
            <Badge variant="outline">{translateCopy('replacemententry.badge')}</Badge>
          </div>
          <p className="c-entries-editor__id">{translateCopy('entryeditor.entryId')}<code className="c-mono">{entryId}</code></p>
          <p className="c-entries-editor__id">
            {translateCopy('replacemententry.target')}{' '}
            <code className="c-mono" title={`${target.packageId} · ${target.entryId}`}>{target.packageId} · {target.entryId}</code>
          </p>
        </div>
        <div className="c-entries-editor__actions">
          <FeedbackHint label={translateCopy('entryeditor.entrySave')} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
          <Button
            ref={deleteButtonRef}
            type="button"
            size="sm"
            variant="destructive"
            disabled={!sectionEditable || deleting}
            onClick={() => setDeleteOpen(true)}
          >
            {translateCopy('entryeditor.deleteEntry')}
          </Button>
        </div>
      </header>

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
              {dependencyPending ? translateCopy('replacemententry.addingDependency') : translateCopy(needsPin ? 'replacemententry.pin' : 'replacemententry.addDependency')}
            </Button>
          )}
          role="status"
          title={translateCopy(needsPin ? 'replacemententry.pinTitle' : 'replacemententry.dependencyMissingTitle')}
          tone="warning"
        >
          {needsPin ? translateCopy('replacemententry.pinHelp', { value1: target.packageId, value2: ownerVersion })
            : translateCopy('replacemententry.dependencyMissing', { value1: target.packageId })}
          {dependencyError !== null ? (
            <p role="alert">{presentAuthoringFailureNotice({ error: dependencyError, fallbackKey: 'replacemententry.dependencyFailed' }, messages, locale)}</p>
          ) : null}
        </Notice>
      ) : null}

      <Field>
        <FieldLabel htmlFor={`entry-${entryId}-owner-version`}>{translateCopy('replacemententry.originalVersion')}</FieldLabel>
        <NativeSelect
          id={`entry-${entryId}-owner-version`}
          disabled={pendingEdit || owner.versions.length === 0}
          value={ownerVersion ?? ''}
          onChange={(event) => setChosenVersion(event.currentTarget.value)}
        >
          {owner.versions.map((version) => <NativeSelectOption key={version} value={version}>{version}</NativeSelectOption>)}
        </NativeSelect>
        <FieldDescription>
          {owner.versions.length === 0 && !owner.search.isLoading
            ? translateCopy('replacemententry.noVersions')
            : `${target.packageId} · ${translateCopy('replacemententry.originalVersionHelp')}`}
        </FieldDescription>
      </Field>

      {ownerVersion !== null && !original ? (
        originalRead.error ? (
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
            {presentAuthoringFailureNotice({ error: originalRead.error, fallbackKey: 'replacemententry.originalUnavailable' }, messages, locale)}
          </Notice>
        ) : <p role="status">{translateCopy('replacemententry.loadingOriginal')}</p>
      ) : null}

      {original && evaluation && !evaluation.ok ? (
        <Notice
          action={editable ? (
            <Button type="button" size="sm" variant="outline" onClick={() => updatePatch([])}>
              {translateCopy('replacemententry.recreate')}
            </Button>
          ) : undefined}
          role="alert"
          title={translateCopy('replacemententry.patchFailedTitle')}
          tone="error"
        >
          {translateCopy('replacemententry.patchFailed', { value1: target.packageId, value2: original.ownerVersion })}
          {' '}<code className="c-mono">{failurePointer(evaluation.failure) || '/'}</code>
        </Notice>
      ) : null}

      {original && edited !== null ? (
        <>
          <p className="c-entries-editor__note">{translateCopy('replacemententry.identityLocked')}</p>
          <details className="c-disclosure c-disclosure--boxed c-entries-json">
            <summary>{translateCopy('replacemententry.changes', { value1: value.patch.length })}</summary>
            {value.patch.length === 0
              ? <p>{translateCopy('replacemententry.noChanges')}</p>
              : <pre className="c-mono">{patchSummary(value.patch)}</pre>}
          </details>
          {isWorkshopEntityEntry({ type: kind }) ? (
            <ReplacementEntityFields
              kind={kind as WorkshopEntityEntryKind}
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
              draftId={draftId}
            />
          ) : (
            <ReplacementResourceFields
              kind={kind}
              edited={edited}
              change={change}
              editable={editable}
              idPrefix={`entry-${entryId}`}
            />
          )}
        </>
      ) : null}

      <EntryDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        returnFocusRef={deleteButtonRef}
        busy={deleting}
        onConfirm={removeEntry}
      />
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
  draftId,
}: Readonly<{
  kind: WorkshopEntityEntryKind;
  original: WorkshopEntryPatchJson;
  edited: WorkshopEntryPatchJson;
  change: (content: WorkshopEntryPatchJson) => void;
  editable: boolean;
  entryId: string;
  variant: WorkshopAuthoringMode;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  onUploadImage: (file: File, onProgress: (percentage: number) => void) => Promise<string>;
  flush: () => Promise<void>;
  focusPointer: string | null;
  textPosition: EditorTextPosition | null;
  worldbookFieldsRef: RefObject<WorldbookFieldsHandle | null>;
  draftId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const Form = editorEntryForm(kind);
  const images = patchImages(edited);
  const retained = images.filter(isPublishedImage);
  const formEntry = {
    type: kind,
    operation: 'add',
    content: edited,
  } as unknown as EditorEntityEntry;
  const focusTargetId = focusPointer
    ? Form.fieldId(formEntry as never, `entry-${entryId}`, entryContentPathForPointer(focusPointer))
    : null;
  useEffect(() => {
    if (!focusTargetId) return;
    const frame = window.requestAnimationFrame(() => {
      if (focusTargetId === `entry-${entryId}-worldbook-content`) worldbookFieldsRef.current?.focusContent(textPosition);
      else focusEditorElement(focusTargetId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entryId, focusTargetId, textPosition, worldbookFieldsRef]);
  const originalEntry = { type: kind, operation: 'add', content: original } as unknown as EditorEntityEntry;
  // A replacement that turns participation on for its target needs the
  // character-pool DLC like a new participating Character.
  const turnsParticipationOn = Form.showsDependencyNotice?.(formEntry as never) === true
    && Form.showsDependencyNotice?.(originalEntry as never) !== true;
  return (
    <>
      {variant === 'full' && editable && turnsParticipationOn ? <CharacterDependencyNotice draftId={draftId} /> : null}
      {retained.length > 0 ? (
        <p className="c-entries-editor__note">{translateCopy('replacemententry.retainedImages', { value1: retained.length })}</p>
      ) : null}
      <Form.Fields
        entry={formEntry as never}
        update={(next) => change(normalizeDraftEntityContent(next.content))}
        flush={flush}
        editable={editable}
        idPrefix={`entry-${entryId}`}
        entryId={entryId}
        variant={variant}
        focusTargetId={focusTargetId}
        textPosition={textPosition}
        assets={assets}
        onUploadImage={onUploadImage}
        worldbookFieldsRef={worldbookFieldsRef}
        identityLocked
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
  kind: WorkshopEntryKind;
  edited: WorkshopEntryPatchJson;
  change: (content: WorkshopEntryPatchJson) => void;
  editable: boolean;
  idPrefix: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'reading' | 'changed' | 'invalid'>('idle');
  const label = workshopEntryLabel({ type: kind, operation: 'add', content: edited } as unknown as WorkshopEntryFactSource);
  const kindLabel = entryTypeLabel(kind, locale);
  const resource = isWorkshopEntryResourceKind(kind);

  function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || file.size > WORKSHOP_LOCAL_JSON_RESOURCE_LIMITS.utf8Bytes) {
        if (file) setStatus('invalid');
        return;
      }
      setStatus('reading');
      const text = yield* readEntryFile(file).pipe(Effect.orElseSucceed(() => null));
      const preview = text === null
        ? null
        : parseTavernJsonImport(text, { mode: 'append', existingEntries: [], scriptEditingEnabled: true });
      const [candidate] = preview?.entries ?? [];
      const imported = preview?.canImport && preview.entries.length === 1 && candidate?.type === kind
        ? editorEntryKind(kind).importedEntry?.(candidate as never)
        : undefined;
      if (!imported || !('content' in imported)) {
        setStatus('invalid');
        return;
      }
      change(imported.content as WorkshopEntryPatchJson);
      setStatus('changed');
    }));
  }

  return (
    <div className="c-entries-entity">
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-name`}>{translateCopy('resourceentry.name')}</FieldLabel>
        <Input id={`${idPrefix}-name`} value={label} disabled readOnly />
      </Field>
      <SettingsToggleRow
        id={`${idPrefix}-enabled`}
        label={translateCopy('resourceentry.enabledByDefault')}
        checked={replacementDefaultEnabled(kind, edited)}
        disabled={!editable}
        onCheckedChange={(enabled) => change(withReplacementDefaultEnabled(kind, edited, enabled))}
      />
      {resource ? (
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
              {status === 'invalid' ? (
                <FeedbackHint label={translateCopy('resourceentry.replaceResource')} message={translateCopy('resourceentry.replaceNeedsOneEntry')} />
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
      ) : null}
      <details className="c-disclosure c-disclosure--boxed c-entries-json">
        <summary>{translateCopy('replacemententry.viewEdited')}</summary>
        <pre className="c-mono">{JSON.stringify(edited, null, 2)}</pre>
      </details>
    </div>
  );
}
