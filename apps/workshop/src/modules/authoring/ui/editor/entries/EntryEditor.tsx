'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/entries/messages';


import { FeedbackHint } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { BookOpen } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';

import type {
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryReadModelV1,
  WorkshopAuthoringMode,
} from '@/modules/authoring/domain';
import { withDefaultCharacterNameKey, withEntryRecursionDisabled } from '@/modules/authoring/domain/entry-mutations';
import { WORKSHOP_IMAGE_NAME_MAX_LENGTH, type DraftEntryV1 } from '@/modules/content/domain';
import { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from '@/modules/content/domain/entry-rules';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { HelpHint } from '@/modules/shell/ui/HelpHint';
import { Notice } from '@/modules/shell/ui/Notice';

import { convertEntry, deleteEntry, getEntry, updateEntry } from '../../api/entries';
import { presentDraftSaveMessage } from '../../failures';
import { ConfirmDialog } from '@/modules/shell/ui/ConfirmDialog';
import { useAutosave, useDraftCoordinator, useDraftSection } from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { localEntryIssues } from '../local-validation';
import { entryFieldIdForPointer, focusEditorElement, focusTextPosition } from '../navigation';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';
import { RegexFields, WorldbookFields, type WorldbookFieldsHandle } from './EntryFields';
import { EntryImagesEditor } from './EntryImagesEditor';
import { getEntryTypeCopy } from './EntryOrderGroup';

export interface EntryEditorProps {
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  closeAllRecursionPending?: boolean;
  editable: boolean;
  focusPointer: string | null;
  initial: WorkshopAuthoringEntryReadModelV1;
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

export const EntryEditor = memo(function EntryEditor({
  assets,
  closeAllRecursionPending = false,
  editable,
  focusPointer,
  initial,
  onCloseAllRecursion,
  onDeleted,
  onEntryCollectionMutationPendingChange,
  onUploadImage,
  textPosition,
  variant = 'full',
}: EntryEditorProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const coordinator = useDraftCoordinator();
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getEntry(initial.draftId, initial.entryId);
      return { revision: loaded.revision, value: loaded.entry };
    },
    save: (entry: DraftEntryV1, expectedRevision: number) => updateEntry({
      draftId: initial.draftId,
      entryId: initial.entryId,
      expectedRevision,
      entry,
    }),
  }), [initial.draftId, initial.entryId]);
  const controller = useDraftSection<DraftEntryV1>(`entry:${initial.entryId}`, {
    revision: initial.revision,
    value: initial.entry,
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: `entry:${initial.entryId}`,
    target: {
      kind: 'entry',
      identity: initial.entryId,
      label: initial.entry.type === 'regex'
        ? initial.entry.content.scriptName
        : initial.entry.content.displayName,
    },
    valueSchema: workshopDraftWebMcpValueSchemas.entry,
    editable,
    onTargetRemoved: () => onDeleted?.(initial.entryId),
  });
  const entry = controller.snapshot.value;
  const entryLabel = entry.type === 'regex' ? entry.content.scriptName : entry.content.displayName;
  const [pending, setPending] = useState<'delete' | 'convert' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [jsonOpen, setJsonOpen] = useState(false);
  const entryJson = useMemo(() => jsonOpen ? JSON.stringify(entry, null, 2) : null, [entry, jsonOpen]);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const worldbookFieldsRef = useRef<WorldbookFieldsHandle>(null);
  const [touchedFieldIds, setTouchedFieldIds] = useState<ReadonlySet<string>>(new Set());
  const idPrefix = `entry-${initial.entryId}`;
  const focusTargetId = entryFieldIdForPointer(entry, idPrefix, focusPointer);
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
      fieldId: entryFieldIdForPointer(entry, idPrefix, issue.pointer),
    }))
    .filter((issue) => (
      issue.fieldId && (issue.severity === 'warning' || touchedFieldIds.has(issue.fieldId))
    ));
  const hasErrors = authoritativeIssues.some((issue) => issue.severity === 'error')
    || localIssues.some((issue) => issue.severity === 'error');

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
              <Badge variant="outline">{getEntryTypeCopy(locale)[entry.type]}</Badge>
            </div>
            <p className="c-entries-editor__id">{translateCopy("entryeditor.entryId")}<code className="c-mono">{initial.entryId}</code></p>
          </div>
          <div className="c-entries-editor__actions">
            <FeedbackHint label={translateCopy("entryeditor.entrySave")} message={presentDraftSaveMessage(controller.snapshot.message, locale)} />
            {entry.type === 'worldbook' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!editable || pending !== null}
                onClick={() => void convert('character').catch(() => undefined)}
              >
                {pending === 'convert' ? translateCopy("entryeditor.converting") : translateCopy("entryeditor.convertToCharacter")}
              </Button>
            ) : null}
            {entry.type === 'character' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!editable || pending !== null}
                onClick={() => void convert('worldbook').catch(() => undefined)}
              >
                {pending === 'convert' ? (
                  <LoadingIcon data-icon="inline-start" />
                ) : (
                  <BookOpen aria-hidden="true" data-icon="inline-start" />
                )}
                {pending === 'convert' ? translateCopy("converting2") : translateCopy("entryeditor.convertToWorldbook")}
              </Button>
            ) : null}
            {entry.type === 'regex' ? (
              <p className="c-entries-editor__note">{translateCopy("entryeditor.regexEntriesCannotBeConvertedToOtherTypes")}</p>
            ) : null}
            <Button
              ref={deleteButtonRef}
              type="button"
              size="sm"
              variant="destructive"
              disabled={!editable || pending !== null}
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
          action={!hasErrors && onCloseAllRecursion ? (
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
              const fieldId = entryFieldIdForPointer(entry, idPrefix, issue.pointer);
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

      {variant === 'full' && editable && entry.type === 'character' && entry.content.worldbook.enabled ? (
        <CharacterDependencyNotice draftId={initial.draftId} />
      ) : null}

      {entry.type === 'regex' ? (
        <RegexFields
          idPrefix={idPrefix}
          content={entry.content}
          disabled={!editable}
          focusTargetId={focusTargetId}
          textPosition={textPosition}
          onChange={(content) => controller.update({ type: 'regex', content })}
        />
      ) : (
        <div className="c-entries-entity">
          <Field>
            <div className="c-entries-field-label-row">
              <FieldLabel htmlFor={`${idPrefix}-display-name`}>
                {entry.type === 'character' ? translateCopy("entryeditor.characterName") : translateCopy("entryeditor.worldbookName")}
              </FieldLabel>
              {entry.type === 'character' ? (
                <HelpHint label={translateCopy("entryeditor.characterName")} size="compact">
                  {translateCopy("entryeditor.enterTheCharacterNameDirectlyWithoutColonsOrOr")}</HelpHint>
              ) : null}
            </div>
            <Input
              id={`${idPrefix}-display-name`}
              value={entry.content.displayName}
              maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
              disabled={!editable}
              onBlur={() => {
                if (!editable) return;
                const next = withDefaultCharacterNameKey(entry);
                if (next !== entry) controller.update(next);
              }}
              onChange={(event) => controller.update({ ...entry, content: { ...entry.content, displayName: event.currentTarget.value } })}
            />
          </Field>
          <EntryImagesEditor
            assets={assets}
            disabled={!editable}
            idPrefix={idPrefix}
            images={entry.content.images}
            onQuickUpload={onUploadImage}
            onChange={(images) => controller.update({
              ...entry,
              content: { ...entry.content, images: [...images] },
            })}
            onDirectUploadChange={controller.flush}
          />
          <section aria-labelledby={`entry-${initial.entryId}-worldbook`}>
            <div className="c-entries-subheading">
              <div className="c-entries-field-label-row">
                <h4 id={`entry-${initial.entryId}-worldbook`}>{variant === 'single_character' ? translateCopy("entryeditor.characterSettings") : translateCopy("entryeditor.worldbookContent")}</h4>
                <HelpHint label={variant === 'single_character' ? translateCopy("entryeditor.characterSettings") : translateCopy("entryeditor.worldbookContent")} size="compact">{variant === 'single_character' ? translateCopy("entryeditor.describeTheCharacterSIdentityPersonalityHistoryAndOther") : translateCopy("entryeditor.thisContentMatchesKeywordsAndIsInjectedIntoConversations")}</HelpHint>
              </div>
            </div>
            <WorldbookFields
              ref={worldbookFieldsRef}
              variant={variant}
              assets={assets}
              idPrefix={`${idPrefix}-worldbook`}
              content={entry.content.worldbook}
              disabled={!editable}
              onChange={(worldbook) => controller.update({ ...entry, content: { ...entry.content, worldbook } })}
            />
          </section>
        </div>
      )}

      {variant === 'full' ? (
        <details className="c-ed-disclosure c-ed-disclosure--boxed c-entries-json" onToggle={(event) => setJsonOpen(event.currentTarget.open)}>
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

