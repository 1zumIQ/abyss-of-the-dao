'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type RefObject } from 'react';

import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryReadModel,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';
import { withEntryRecursionDisabled } from '@daoyuan/editor/domain/entry-mutations';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import {
  isWorkshopReplacementEntry,
  workshopEntryLabel,
  type WorkshopEntityEntryKind,
} from '@daoyuan/domain/entry-content/facts';
import {
  isWorkshopEntryResourceReference,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';
import { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from '@daoyuan/rules/entry';
import { Notice } from '@daoyuan/ui/notice';

import { convertEntry, deleteEntry, getEntry, updateEntry, updateEntryMetadata } from '../../api/entries';
import { attachEntryContent, prepareEntryContent } from '../../api/entry-content-upload';
import { presentDraftSaveMessage } from '../../failures';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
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
import { localEntryIssues } from '@daoyuan/editor/ui/local-validation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { entryContentPathForPointer, focusEditorElement, focusTextPosition } from '../navigation';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';
import type { WorldbookFieldsHandle } from './kinds/EntryFields';
import { editorEntryForm, editorResourceEntryForm, entryTypeLabel } from './kinds';
import type { EditorEntityEntry } from './kinds/behavior';
import { ResourceEntryFields, type ResourceReplacementOutcome } from './ResourceEntryFields';
import { ReplacementEntryEditor, type ReplacementEntryEditorProps } from './ReplacementEntryEditor';

export interface EntryEditorProps {
  initialOwnerVersion?: string;
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  closeAllRecursionPending?: boolean;
  editable: boolean;
  focusPointer: string | null;
  initial: WorkshopAuthoringEntryReadModel;
  onCloseAllRecursion?: () => void | Promise<void>;
  onDeleted?: (entryId: string) => void;
  onEntryCollectionMutationPendingChange?: (pending: boolean) => void;
  onUploadImage: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  textPosition: EditorTextPosition | null;
  variant?: WorkshopAuthoringMode;
}

type InlineEntryReadModel = WorkshopAuthoringEntryReadModel & Readonly<{ entry: EditorEntityEntry }>;
type ResourceEntryReadModel = WorkshopAuthoringEntryReadModel & Readonly<{ entry: WorkshopEntryResourceReference }>;

/**
 * Regex/script entries are resource references: their content changes only by
 * replacing the resource, so they have metadata controls instead of field editors.
 * A replacement edits the exact original of another owner's entry.
 */
export const EntryEditor = memo(function EntryEditor(props: EntryEditorProps) {
  const { entry } = props.initial;
  if (isWorkshopReplacementEntry(entry)) {
    return (
      <ReplacementEntryEditor
        initialOwnerVersion={props.initialOwnerVersion}
        assets={props.assets}
        editable={props.editable}
        initial={props.initial as ReplacementEntryEditorProps['initial']}
        onDeleted={props.onDeleted}
        onEntryCollectionMutationPendingChange={props.onEntryCollectionMutationPendingChange}
        onUploadImage={props.onUploadImage}
        variant={props.variant}
      />
    );
  }
  if (isWorkshopEntryResourceReference(entry)) {
    return <ResourceEntryEditor {...props} initial={props.initial as ResourceEntryReadModel} />;
  }
  return <InlineEntryEditor {...props} initial={props.initial as InlineEntryReadModel} />;
});

function EntryTitle({ entryId, label, type }: Readonly<{
  entryId: string;
  label: string;
  type: WorkshopAuthoringEntryReadModel['entry']['type'];
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-entries-editor__title">
      <div className="c-entries-editor__title-row">
        <h3 id="entry-editor-title" tabIndex={-1} title={label}>{label}</h3>
        <Badge variant="outline">{entryTypeLabel(type, locale)}</Badge>
      </div>
      <p className="c-entries-editor__id">{translateCopy("entryeditor.entryId")}<code className="c-mono">{entryId}</code></p>
    </div>
  );
}

/** Deletes one entry after flushing the ordering, which a deletion would otherwise invalidate. */
function useEntryDeletion({ draftId, entryId, controller, onDeleted, onPendingChange }: Readonly<{
  draftId: string;
  entryId: string;
  controller: Pick<ReturnType<typeof useDraftSection>, 'structural'>;
  onDeleted?: (entryId: string) => void;
  onPendingChange?: (pending: boolean) => void;
}>) {
  const coordinator = useDraftCoordinator();
  return useCallback(() => runPromise(Effect.gen(function* () {
    onPendingChange?.(true);
    yield* Effect.gen(function* () {
      yield* awaitPort(coordinator.flush('entries'));
      yield* awaitPort(controller.structural(
        'delete_draft_entry',
        (expectedRevision) => deleteEntry({ draftId, entryId, expectedRevision }),
        ['entries'],
      ));
      onDeleted?.(entryId);
    }).pipe(
      Effect.ensuring(Effect.sync(() => {
        onPendingChange?.(false);
      })),
    );
  })), [controller, coordinator, draftId, entryId, onDeleted, onPendingChange]);
}

function EntryDeleteDialog({ open, onOpenChange, busy, returnFocusRef, onConfirm }: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onConfirm: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (returnFocusRef.current?.isConnected) {
          returnFocusRef.current.focus({ preventScroll: true });
        }
      }}
      title={translateCopy("deleteEntry2")}
      description={translateCopy("entryeditor.theEntryWillBeRemovedFromTheCurrentDraft")}
      confirmLabel={translateCopy("entryeditor.deleteEntry")}
      destructive
      busy={busy}
      onConfirm={onConfirm}
    />
  );
}

const ResourceEntryEditor = memo(function ResourceEntryEditor({
  editable: sectionEditable,
  initial,
  onDeleted,
  onEntryCollectionMutationPendingChange,
}: EntryEditorProps & Readonly<{ initial: ResourceEntryReadModel }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const scriptEditingEnabled = useDraftScriptEditingEnabled();
  // Script entries stay visible but read-only while script editing is closed.
  const scriptLocked = editorEntryKind(initial.entry.type).requiresScriptEditing && !scriptEditingEnabled;
  const editable = sectionEditable && !scriptLocked;
  const sectionId = `entry:${initial.entryId}`;
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getEntry(initial.draftId, initial.entryId));
      return { revision: loaded.revision, value: loaded.entry as WorkshopEntryResourceReference };
    })),
    // A metadata save sends only the name and default switch; it never carries content.
    save: (entry: WorkshopEntryResourceReference, expectedRevision: number) => updateEntryMetadata({
      draftId: initial.draftId,
      entryId: initial.entryId,
      expectedRevision,
      name: entry.name,
      enabled: entry.enabled,
    }),
  }), [initial.draftId, initial.entryId]);
  const controller = useDraftSection<WorkshopEntryResourceReference>(sectionId, {
    revision: initial.revision,
    value: initial.entry,
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId,
    target: { kind: 'entry', identity: initial.entryId, label: initial.entry.name },
    valueSchema: workshopDraftWebMcpValueSchemas.entryResource,
    // Agents change metadata with manage_entries; the section is never replaced whole.
    editable: false,
    onTargetRemoved: () => onDeleted?.(initial.entryId),
  });
  const entry = controller.snapshot.value;
  // Findings and review feedback point into the native body, which has no
  // editable fields here; list them so the author sees what to replace.
  const issues = useAuthoringFieldIssues({ area: 'entries', entryId: initial.entryId });
  const hasErrors = issues.some((issue) => issue.severity === 'error');
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const removeEntry = useEntryDeletion({
    draftId: initial.draftId,
    entryId: initial.entryId,
    controller,
    onDeleted,
    onPendingChange: onEntryCollectionMutationPendingChange,
  });

  function replace(nativeJson: string): Promise<ResourceReplacementOutcome> {
    return runPromise(Effect.gen(function* () {
      const prepared = yield* awaitPort(prepareEntryContent({
        draftId: initial.draftId,
        resourceKind: entry.type,
        nativeJson,
      }));
      let outcome: ResourceReplacementOutcome = 'attached';
      yield* awaitPort(controller.structural('attach_entry_content', (expectedRevision) => runPromise(Effect.gen(function* () {
        const attached = yield* awaitPort(attachEntryContent({
          prepared,
          draftId: initial.draftId,
          expectedRevision,
          operation: { kind: 'replace', entryId: initial.entryId },
        }));
        outcome = attached.status;
        return attached;
      })), [sectionId]));
      return outcome;
    }));
  }

  return (
    <article className="c-entries-editor c-panel" aria-labelledby="entry-editor-title">
      <header className="c-entries-editor__head">
        <EntryTitle entryId={initial.entryId} label={workshopEntryLabel(entry)} type={entry.type} />
        <div className="c-entries-editor__actions">
          <FeedbackHint label={translateCopy("entryeditor.entrySave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
          <p className="c-entries-editor__note">{translateCopy(editorResourceEntryForm(entry.type).conversionNote)}</p>
          <Button
            ref={deleteButtonRef}
            type="button"
            size="sm"
            variant="destructive"
            disabled={!sectionEditable || deleting}
            onClick={() => setDeleteOpen(true)}
          >
            {translateCopy("entryeditor.deleteEntry")}</Button>
        </div>
      </header>

      {scriptLocked && sectionEditable ? (
        <Notice role="status" tone="info">{translateCopy("entryeditor.scriptEditingUnavailable")}</Notice>
      ) : null}

      {issues.length > 0 ? (
        <Notice
          role="status"
          title={hasErrors ? translateCopy("entryeditor.currentEntryIssues") : translateCopy("entryeditor.entryNotices")}
          tone={hasErrors ? 'error' : 'warning'}
        >
          <ul className="c-entries-issues">
            {issues.map((issue, index) => (
              <li key={`${index}:${issue.message}`}>{issue.message}</li>
            ))}
          </ul>
          {hasErrors ? (
            <p className="c-entries-issues__help">
              {translateCopy("entryeditor.afterFixingIssuesValidateAgainInVersionsAndSubmission")}</p>
          ) : null}
        </Notice>
      ) : null}

      <p className="c-entries-editor__note">{translateCopy("resourceentry.contentChangesByReplacing")}</p>
      <ResourceEntryFields
        entry={entry}
        draftId={initial.draftId}
        entryId={initial.entryId}
        idPrefix={`entry-${initial.entryId}`}
        editable={editable}
        scriptEditingEnabled={scriptEditingEnabled}
        update={controller.update}
        replace={replace}
      />

      <EntryDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        busy={deleting}
        returnFocusRef={deleteButtonRef}
        onConfirm={() => {
          if (deleting) return;
          setDeleting(true);
          settleDraftCommand(
            portStep(() => removeEntry()).pipe(
              Effect.tap(() => Effect.sync(() => { setDeleteOpen(false); })),
              Effect.ensuring(Effect.sync(() => { setDeleting(false); })),
            ),
            'delete_draft_entry',
          );
        }}
      />
    </article>
  );
});

const InlineEntryEditor = memo(function InlineEntryEditor({
  assets,
  closeAllRecursionPending = false,
  editable: sectionEditable,
  focusPointer,
  initial,
  onCloseAllRecursion,
  onDeleted,
  onEntryCollectionMutationPendingChange,
  onUploadImage,
  textPosition,
  variant = 'full',
}: EntryEditorProps & Readonly<{ initial: InlineEntryReadModel }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const coordinator = useDraftCoordinator();
  const scriptEditingEnabled = useDraftScriptEditingEnabled();
  // Script entries stay visible but read-only while script editing is closed.
  const scriptLocked = editorEntryKind(initial.entry.type).requiresScriptEditing && !scriptEditingEnabled;
  const editable = sectionEditable && !scriptLocked;
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getEntry(initial.draftId, initial.entryId));
      return { revision: loaded.revision, value: loaded.entry as EditorEntityEntry };
    })),
    save: (entry: EditorEntityEntry, expectedRevision: number) => updateEntry({
      draftId: initial.draftId,
      entryId: initial.entryId,
      expectedRevision,
      entry,
    }),
  }), [initial.draftId, initial.entryId]);
  const controller = useDraftSection<EditorEntityEntry>(`entry:${initial.entryId}`, {
    revision: initial.revision,
    value: initial.entry,
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: `entry:${initial.entryId}`,
    target: {
      kind: 'entry',
      identity: initial.entryId,
      label: workshopEntryLabel(initial.entry),
    },
    valueSchema: workshopDraftWebMcpValueSchemas.entry,
    editable,
    onTargetRemoved: () => onDeleted?.(initial.entryId),
  });
  const entry = controller.snapshot.value;
  const entryLabel = workshopEntryLabel(entry);
  const Form = editorEntryForm(entry.type);
  const [pending, setPending] = useState<'delete' | 'convert' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const entryJson = useMemo(() => jsonOpen ? JSON.stringify(entry, null, 2) : null, [entry, jsonOpen]);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const worldbookFieldsRef = useRef<WorldbookFieldsHandle>(null);
  const [touchedFieldIds, setTouchedFieldIds] = useState<ReadonlySet<string>>(new Set());
  const idPrefix = `entry-${initial.entryId}`;
  const fieldIdForPointer = (pointer: string | null) => (
    pointer ? Form.fieldId(entry, idPrefix, entryContentPathForPointer(pointer)) : null
  );
  const focusTargetId = fieldIdForPointer(focusPointer);
  const authoritativeIssues = useAuthoringFieldIssues({
    area: 'entries',
    entryId: initial.entryId,
  }).map((issue) => ({
    message: issue.message,
    pointer: 'pointer' in issue.locator ? issue.locator.pointer ?? '' : '',
    severity: issue.severity,
  }));
  const rawLocalIssues = useMemo(() => localEntryIssues(entry, locale), [entry, locale]);
  const localIssues = rawLocalIssues
    .map((issue) => ({
      ...issue,
      fieldId: fieldIdForPointer(issue.pointer),
    }))
    .filter((issue) => (
      issue.fieldId && (issue.severity === 'warning' || touchedFieldIds.has(issue.fieldId))
    ));
  const hasErrors = authoritativeIssues.some((issue) => issue.severity === 'error')
    || localIssues.some((issue) => issue.severity === 'error');
  const hasRecursionWarning = localIssues.some((issue) => (
    issue.code === ENTRY_RECURSION_ACTIVATION_FINDING_CODE
  ));

  const focusEntryField = useCallback((
    fieldId: string | null,
    position: EditorTextPosition | null = null,
  ) => {
    if (fieldId === `${idPrefix}-worldbook-content`) {
      worldbookFieldsRef.current?.focusContent(position);
      return;
    }
    const target = fieldId ? document.getElementById(fieldId) : null;
    if (target instanceof HTMLTextAreaElement && position) {
      focusTextPosition(target, position);
      return;
    }
    focusEditorElement(fieldId);
  }, [idPrefix]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      focusEntryField(focusTargetId, textPosition);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusEntryField, focusTargetId, textPosition]);

  const deleteEntryNow = useEntryDeletion({
    draftId: initial.draftId,
    entryId: initial.entryId,
    controller,
    onDeleted,
    onPendingChange: onEntryCollectionMutationPendingChange,
  });

  function removeEntry() {
    return runPromise(Effect.gen(function* () {
      if (pending) return;
      setPending('delete');
      yield* Effect.gen(function* () {
        yield* awaitPort(deleteEntryNow());
        setDeleteOpen(false);
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  function convert(targetType: WorkshopEntityEntryKind) {
    return runPromise(Effect.gen(function* () {
      if (pending) return;
      setPending('convert');
      onEntryCollectionMutationPendingChange?.(true);
      yield* Effect.gen(function* () {
        yield* awaitPort(coordinator.flush('entries'));
        yield* awaitPort(controller.structural(
          'convert_draft_entry',
          (expectedRevision) => convertEntry({
            draftId: initial.draftId,
            entryId: initial.entryId,
            expectedRevision,
            targetType,
          }),
          [`entry:${initial.entryId}`, 'entries'],
        ));
      }).pipe(
        Effect.ensuring(Effect.sync(() => {
          onEntryCollectionMutationPendingChange?.(false);
          setPending(null);
        })),
      );
    }));
  }

  function touchField(event: FocusEvent<HTMLElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.id) return;
    setTouchedFieldIds((current) => (
      current.has(target.id) ? current : new Set(current).add(target.id)
    ));
  }

  return (
    <article
      className="c-entries-editor c-panel"
      aria-labelledby="entry-editor-title"
      onBlurCapture={touchField}
    >
      {variant === 'full' ? (
        <header className="c-entries-editor__head">
          <EntryTitle entryId={initial.entryId} label={entryLabel} type={entry.type} />
          <div className="c-entries-editor__actions">
            <FeedbackHint label={translateCopy("entryeditor.entrySave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
            <Form.Action
              editable={editable}
              pending={pending}
              convert={(targetType) => settleDraftCommand(portStep(() => convert(targetType)), 'convert_draft_entry')}
            />
            <Button
              ref={deleteButtonRef}
              type="button"
              size="sm"
              variant="destructive"
              disabled={!sectionEditable || pending !== null}
              onClick={() => setDeleteOpen(true)}
            >
              {translateCopy("entryeditor.deleteEntry")}</Button>
          </div>
        </header>
      ) : (
        <div className="c-entries-editor__title-row">
          <h3 id="entry-editor-title">{translateCopy("entryeditor.characterContent")}</h3>
          <FeedbackHint label={translateCopy("entryeditor.characterContentSave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
        </div>
      )}

      {authoritativeIssues.length > 0 || localIssues.length > 0 ? (
        <Notice
          role="status"
          title={
            hasErrors
              ? (authoritativeIssues.length > 0 ? translateCopy("entryeditor.currentEntryIssues") : translateCopy("entryeditor.fieldsToFix"))
              : translateCopy("entryeditor.entryNotices")
          }
          tone={hasErrors ? 'error' : 'warning'}
          action={!hasErrors && hasRecursionWarning && onCloseAllRecursion ? (
            <Button
              type="button"
              size="sm"
              disabled={!editable || closeAllRecursionPending}
              onClick={() => void onCloseAllRecursion()}
            >
              {closeAllRecursionPending ? translateCopy("entryeditor.closing") : translateCopy("entryeditor.disableRecursionForAllEntries")}
            </Button>
          ) : undefined}
        >
          <ul className="c-entries-issues">
            {authoritativeIssues.map((issue) => {
              const fieldId = fieldIdForPointer(issue.pointer);
              return (
                <li key={`authoritative:${issue.pointer}:${issue.message}`}>
                  <button className="c-entries-issues__link" type="button" onClick={() => focusEntryField(fieldId)}>{issue.message}</button>
                </li>
              );
            })}
            {localIssues.map((issue) => (
              <li key={`${issue.pointer}:${issue.message}`}>
                <button className="c-entries-issues__link" type="button" onClick={() => focusEntryField(issue.fieldId)}>{issue.message}</button>
                {editable && issue.code === ENTRY_RECURSION_ACTIVATION_FINDING_CODE ? (
                  <button
                    type="button"
                    className="c-entries-issues__fix"
                    onClick={() => controller.update(withEntryRecursionDisabled(entry))}
                  >
                    {translateCopy("entryeditor.disableRecursion")}</button>
                ) : null}
              </li>
            ))}
          </ul>
          {hasErrors ? (
            <p className="c-entries-issues__help">
              {translateCopy("entryeditor.afterFixingIssuesValidateAgainInVersionsAndSubmission")}</p>
          ) : null}
        </Notice>
      ) : null}

      {variant === 'full' && editable && Form.showsDependencyNotice?.(entry) === true ? (
        <CharacterDependencyNotice draftId={initial.draftId} />
      ) : null}

      {scriptLocked && sectionEditable ? (
        <Notice role="status" tone="info">{translateCopy("entryeditor.scriptEditingUnavailable")}</Notice>
      ) : null}

      <Form.Fields
        entry={entry}
        update={controller.update}
        flush={controller.flush}
        editable={editable}
        idPrefix={idPrefix}
        entryId={initial.entryId}
        variant={variant}
        focusTargetId={focusTargetId}
        textPosition={textPosition}
        assets={assets}
        onUploadImage={onUploadImage}
        worldbookFieldsRef={worldbookFieldsRef}
      />

      {variant === 'full' ? (
        <details className="c-disclosure c-disclosure--boxed c-entries-json" onToggle={(event) => setJsonOpen(event.currentTarget.open)}>
          <summary>{translateCopy("entryeditor.viewEntryDataReadOnly")}</summary>
          {jsonOpen ? <pre className="c-mono">{entryJson}</pre> : null}
        </details>
      ) : null}

      {variant === 'full' ? <EntryDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        busy={pending === 'delete'}
        returnFocusRef={deleteButtonRef}
        onConfirm={() => settleDraftCommand(portStep(() => removeEntry()), 'delete_draft_entry')}
      /> : null}
    </article>
  );
});
