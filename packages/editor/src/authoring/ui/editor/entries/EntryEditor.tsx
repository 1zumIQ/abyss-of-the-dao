'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';

import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryReadModel,
  WorkshopAuthoringMode,
} from '@daoyuan/editor/authoring/domain';
import { withEntryRecursionDisabled } from '@daoyuan/editor/domain/entry-mutations';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { workshopEntryLabel } from '@daoyuan/domain/entry-content/facts';
import { isWorkshopEntryResourceReference } from '@daoyuan/domain/entry-content/resource';
import { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from '@daoyuan/rules/entry';
import { Notice } from '@daoyuan/ui/notice';

import { convertEntry, deleteEntry, getEntry, updateEntry } from '../../api/entries';
import { presentDraftSaveMessage } from '../../failures';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftScriptEditingEnabled,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { localEntryIssues } from '@daoyuan/editor/ui/local-validation';
import { entryContentPathForPointer, focusEditorElement, focusTextPosition } from '../navigation';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';
import type { WorldbookFieldsHandle } from './kinds/EntryFields';
import { editorEntryForm, entryTypeLabel } from './kinds';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';

export interface EntryEditorProps {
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

type InlineEntryReadModel = WorkshopAuthoringEntryReadModel & Readonly<{ entry: WorkshopDraftEntry }>;

/**
 * Regex/script entries are resource references: their content changes only by
 * replacing the resource, so they have no field editor here.
 */
export const EntryEditor = memo(function EntryEditor(props: EntryEditorProps) {
  return isWorkshopEntryResourceReference(props.initial.entry)
    ? <ResourceEntryView initial={props.initial} />
    : <InlineEntryEditor {...props} initial={props.initial as InlineEntryReadModel} />;
});

function ResourceEntryView({ initial }: Readonly<{ initial: WorkshopAuthoringEntryReadModel }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const entryLabel = workshopEntryLabel(initial.entry);
  return (
    <article className="c-entries-editor c-panel" aria-labelledby="entry-editor-title">
      <header className="c-entries-editor__head">
        <div className="c-entries-editor__title">
          <div className="c-entries-editor__title-row">
            <h3 id="entry-editor-title" tabIndex={-1} title={entryLabel}>{entryLabel}</h3>
            <Badge variant="outline">{entryTypeLabel(initial.entry.type, locale)}</Badge>
          </div>
          <p className="c-entries-editor__id">{translateCopy("entryeditor.entryId")}<code className="c-mono">{initial.entryId}</code></p>
        </div>
      </header>
      <details className="c-disclosure c-disclosure--boxed c-entries-json">
        <summary>{translateCopy("entryeditor.viewEntryDataReadOnly")}</summary>
        <pre className="c-mono">{JSON.stringify(initial.entry, null, 2)}</pre>
      </details>
    </article>
  );
}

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
    load: async () => {
      const loaded = await getEntry(initial.draftId, initial.entryId);
      return { revision: loaded.revision, value: loaded.entry as WorkshopDraftEntry };
    },
    save: (entry: WorkshopDraftEntry, expectedRevision: number) => updateEntry({
      draftId: initial.draftId,
      entryId: initial.entryId,
      expectedRevision,
      entry,
    }),
  }), [initial.draftId, initial.entryId]);
  const controller = useDraftSection<WorkshopDraftEntry>(`entry:${initial.entryId}`, {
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

  async function removeEntry() {
    if (pending) return;
    setPending('delete');
    onEntryCollectionMutationPendingChange?.(true);
    try {
      // Ordering is a real Draft section. Flush it before deleting so the
      // structural mutation cannot invalidate an unsaved ordering document.
      await coordinator.flush('entries');
      await controller.structural(
        'delete_draft_entry',
        (expectedRevision) => deleteEntry({ draftId: initial.draftId, entryId: initial.entryId, expectedRevision }),
        ['entries'],
      );
      setDeleteOpen(false);
      onDeleted?.(initial.entryId);
    } finally {
      onEntryCollectionMutationPendingChange?.(false);
      setPending(null);
    }
  }

  async function convert(targetType: 'worldbook' | 'character') {
    if (pending) return;
    setPending('convert');
    onEntryCollectionMutationPendingChange?.(true);
    try {
      await coordinator.flush('entries');
      await controller.structural(
        'convert_draft_entry',
        (expectedRevision) => convertEntry({
          draftId: initial.draftId,
          entryId: initial.entryId,
          expectedRevision,
          targetType,
        }),
        [`entry:${initial.entryId}`, 'entries'],
      );
    } finally {
      onEntryCollectionMutationPendingChange?.(false);
      setPending(null);
    }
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
          <div className="c-entries-editor__title">
            <div className="c-entries-editor__title-row">
              <h3 id="entry-editor-title" tabIndex={-1} title={entryLabel}>
                {entryLabel}
              </h3>
              <Badge variant="outline">{entryTypeLabel(entry.type, locale)}</Badge>
            </div>
            <p className="c-entries-editor__id">{translateCopy("entryeditor.entryId")}<code className="c-mono">{initial.entryId}</code></p>
          </div>
          <div className="c-entries-editor__actions">
            <FeedbackHint label={translateCopy("entryeditor.entrySave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
            <Form.Action editable={editable} pending={pending} convert={convert} />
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

      {variant === 'full' ? <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (deleteButtonRef.current?.isConnected) {
            deleteButtonRef.current.focus({ preventScroll: true });
          }
        }}
        title={translateCopy("deleteEntry2")}
        description={translateCopy("entryeditor.theEntryWillBeRemovedFromTheCurrentDraft")}
        confirmLabel={translateCopy("entryeditor.deleteEntry")}
        destructive
        busy={pending === 'delete'}
        onConfirm={() => void removeEntry().catch(() => undefined)}
      /> : null}
    </article>
  );
});
