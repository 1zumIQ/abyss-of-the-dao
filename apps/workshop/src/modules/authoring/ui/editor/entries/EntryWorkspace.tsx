'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { cn } from '@daoyuan/ui/cn';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { BookOpen, ListChecks, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';

import type {
  EditorNavigationState,
  EditorTextPosition,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryListV1,
  WorkshopAuthoringEntryReadModelV1,
} from '@/modules/authoring/domain';
import { withDefaultCharacterNameKey } from '@/modules/authoring/domain/entry-mutations';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  type DraftEntryV1,
} from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import {
  moveByOffset,
  reorderByIdentity,
} from '../../components/sortable-list';
import { ConfirmDialog } from '../../components/confirm-dialog';
import {
  convertEntry,
  createEntry,
  deleteEntry,
  deleteEntries,
  getEntry,
  getEntryList,
  importEntries,
  reorderEntries,
  updateEntry,
} from '../../api/entries';
import { uploadAndAttachImage } from '../../api/image-upload';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftSection,
  useDraftSectionSnapshot,
} from '../../state';
import {
  useDraftWebMcpSectionPort,
  useDraftWebMcpStructuralAnchor,
} from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { EditorBackButton } from '../EditorBackButton';
import { localEntryIssues } from '../local-validation';
import {
  entryRegionIdForPointer,
  entryFieldIdForPointer,
  focusEditorElement,
  focusTextPosition,
} from '../navigation';
import { useDraftAssets } from '../use-draft-assets';
import {
  RegexFields,
  WorldbookFields,
  type WorldbookFieldsHandle,
} from './EntryFields';
import { EntryImagesEditor } from './EntryImagesEditor';
import { CharacterDependencyNotice } from './CharacterDependencyNotice';
import { EntryOrderGroup, ENTRY_TYPE_COPY as TYPE_COPY, entrySelectionControlId, type EntryListItem } from './EntryOrderGroup';
import {
  TavernJsonImportDialog,
  type TavernJsonImportCommitInput,
} from './TavernJsonImportDialog';


type EntryType = DraftEntryV1['type'];


/**
 * 把选中条目写入 ?entry= 深链(替换当前历史记录,不堆栈)。
 * history.replaceState 已被 Workshop history tracker 包装,直接调用与其标记机制兼容。
 */
function replaceEntryUrlParam(entryId: string | null): void {
  const url = new URL(window.location.href);
  if (entryId) url.searchParams.set('entry', entryId);
  else url.searchParams.delete('entry');
  // 切换条目后,定位到旧条目字段的深链参数不再适用。
  url.searchParams.delete('focus');
  url.searchParams.delete('line');
  url.searchParams.delete('column');
  window.history.replaceState(window.history.state, '', url);
}

interface EntryEditorProps {
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  editable: boolean;
  focusPointer: string | null;
  initial: WorkshopAuthoringEntryReadModelV1;
  onDeleted: (entryId: string) => void;
  onEntryCollectionMutationPendingChange: (pending: boolean) => void;
  onUploadImage: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  textPosition: EditorTextPosition | null;
}

function EntryEditor({
  assets,
  editable,
  focusPointer,
  initial,
  onDeleted,
  onEntryCollectionMutationPendingChange,
  onUploadImage,
  textPosition,
}: EntryEditorProps) {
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
    onTargetRemoved: () => onDeleted(initial.entryId),
  });
  const entry = controller.snapshot.value;
  const entryLabel = entry.type === 'regex' ? entry.content.scriptName : entry.content.displayName;
  const [pending, setPending] = useState<'delete' | 'convert' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const worldbookFieldsRef = useRef<WorldbookFieldsHandle>(null);
  const nameBeforeEditing = useRef<string | undefined>(undefined);
  const [touchedFieldIds, setTouchedFieldIds] = useState<ReadonlySet<string>>(new Set());
  const idPrefix = `entry-${initial.entryId}`;
  const focusTargetId = entryFieldIdForPointer(entry, idPrefix, focusPointer);
  const authoritativeIssues = useAuthoringFieldIssues({
    area: 'entries',
    entryId: initial.entryId,
  }).map((issue) => ({
    message: issue.message,
    pointer: 'pointer' in issue.locator ? issue.locator.pointer ?? '' : '',
  }));
  const localIssues = localEntryIssues(entry)
    .map((issue) => ({
      ...issue,
      fieldId: entryFieldIdForPointer(entry, idPrefix, issue.pointer),
    }))
    .filter((issue) => issue.fieldId && touchedFieldIds.has(issue.fieldId));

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
    onEntryCollectionMutationPendingChange(true);
    try {
      // Ordering is a real Draft section. Flush it before deleting so the
      // structural mutation cannot invalidate an unsaved ordering document.
      await coordinator.flush('entries');
      await controller.structural(
        (expectedRevision) => deleteEntry({ draftId: initial.draftId, entryId: initial.entryId, expectedRevision }),
        ['entries'],
      );
      setDeleteOpen(false);
      onDeleted(initial.entryId);
    } finally {
      onEntryCollectionMutationPendingChange(false);
      setPending(null);
    }
  }

  async function convert(targetType: 'worldbook' | 'character') {
    if (pending) return;
    setPending('convert');
    onEntryCollectionMutationPendingChange(true);
    try {
      await coordinator.flush('entries');
      await controller.structural(
        (expectedRevision) => convertEntry({
          draftId: initial.draftId,
          entryId: initial.entryId,
          expectedRevision,
          targetType,
        }),
        [`entry:${initial.entryId}`, 'entries'],
      );
    } finally {
      onEntryCollectionMutationPendingChange(false);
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
      <header className="c-entries-editor__head">
        <div className="c-entries-editor__title">
          <div className="c-entries-editor__title-row">
            <h3 id="entry-editor-title" tabIndex={-1} title={entryLabel}>
              {entryLabel}
            </h3>
            <Badge variant="outline">{TYPE_COPY[entry.type]}</Badge>
          </div>
          <p className="c-entries-editor__id">条目 ID <code className="c-mono">{initial.entryId}</code></p>
        </div>
        <div className="c-entries-editor__actions">
          {entry.type === 'worldbook' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || pending !== null}
              onClick={() => void convert('character').catch(() => undefined)}
            >
              {pending === 'convert' ? '正在转换…' : '转换为角色'}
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
              {pending === 'convert' ? '转换中' : '转为世界书'}
            </Button>
          ) : null}
          {entry.type === 'regex' ? (
            <p className="c-entries-editor__note">Regex 条目不能转换为其他类型。</p>
          ) : null}
          <Button
            ref={deleteButtonRef}
            type="button"
            size="sm"
            variant="destructive"
            disabled={!editable || pending !== null}
            onClick={() => setDeleteOpen(true)}
          >
            删除条目
          </Button>
        </div>
      </header>

      {authoritativeIssues.length > 0 || localIssues.length > 0 ? (
        <WorkshopNotice
          role="status"
          title={authoritativeIssues.length > 0 ? '当前条目问题' : '需要修正的字段'}
          tone="error"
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
              </li>
            ))}
          </ul>
          {localIssues.length > 0 ? (
            <p className="c-entries-issues__help">
              点击问题可跳到对应字段。修正后，请在「版本与提交」运行完整校验。
            </p>
          ) : null}
        </WorkshopNotice>
      ) : null}

      {editable && entry.type === 'character' && entry.content.worldbook.enabled ? (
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
                {entry.type === 'character' ? '角色名称' : '世界书名称'}
              </FieldLabel>
              {entry.type === 'character' ? (
                <WorkshopHelpHint label="角色名称" size="compact">
                  请直接填写角色姓名，不允许使用中英文冒号（:、：）或英文下划线（_），如「扩展角色：…」「角色详情：…」。姓名中可以使用「·」。
                  名称编辑完成后会默认加入主要关键词并去重，改名时替换原名称关键词。
                </WorkshopHelpHint>
              ) : null}
            </div>
            <Input
              id={`${idPrefix}-display-name`}
              value={entry.content.displayName}
              maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
              disabled={!editable}
              onFocus={() => { nameBeforeEditing.current = entry.content.displayName; }}
              onBlur={() => {
                if (editable) controller.update(withDefaultCharacterNameKey(entry, nameBeforeEditing.current));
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
                <h4 id={`entry-${initial.entryId}-worldbook`}>世界书正文</h4>
                <WorkshopHelpHint label="世界书正文" size="compact">这些内容按世界书规则参与关键词匹配并注入对话。</WorkshopHelpHint>
              </div>
            </div>
            <WorldbookFields
              ref={worldbookFieldsRef}
              assets={assets}
              idPrefix={`${idPrefix}-worldbook`}
              content={entry.content.worldbook}
              disabled={!editable}
              onChange={(worldbook) => controller.update({ ...entry, content: { ...entry.content, worldbook } })}
            />
          </section>
        </div>
      )}

      <details className="c-entries-json">
        <summary>查看条目数据（只读）</summary>
        <pre className="c-mono">{JSON.stringify(entry, null, 2)}</pre>
      </details>
      {controller.snapshot.message ? <p role="alert" className="c-entries-alert">{controller.snapshot.message}</p> : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (deleteButtonRef.current?.isConnected) {
            deleteButtonRef.current.focus({ preventScroll: true });
          }
        }}
        title="删除条目？"
        description="删除后当前草稿不再包含此条目；已发布的历史版本不会改变。"
        confirmLabel="删除条目"
        destructive
        busy={pending === 'delete'}
        onConfirm={() => void removeEntry().catch(() => undefined)}
      />
    </article>
  );
}

export interface EntryWorkspaceProps {
  assets: WorkshopAuthoringAssetsReadModelV1;
  editable: boolean;
  initialEntry: WorkshopAuthoringEntryReadModelV1 | null;
  initialList: WorkshopAuthoringEntryListV1;
  navigation?: Pick<EditorNavigationState, 'entryId' | 'focusPointer' | 'textPosition'>;
}

type EntryCollectionValue = Readonly<{
  entries: readonly EntryListItem[];
  regexOrder: readonly string[];
  worldbookOrder: readonly string[];
}>;

function entryCollectionValue(entries: readonly EntryListItem[]): EntryCollectionValue {
  return {
    entries,
    worldbookOrder: entries
      .filter((entry) => entry.type !== 'regex')
      .map((entry) => entry.entryId),
    regexOrder: entries
      .filter((entry) => entry.type === 'regex')
      .map((entry) => entry.entryId),
  };
}

function orderedEntryItems(value: EntryCollectionValue): readonly EntryListItem[] {
  const byId = new Map(value.entries.map((entry) => [entry.entryId, entry]));
  const orderedIds = [...value.worldbookOrder, ...value.regexOrder];
  const ordered = orderedIds.flatMap((entryId) => {
    const entry = byId.get(entryId);
    return entry ? [entry] : [];
  });
  const orderedSet = new Set(orderedIds);
  return [
    ...ordered,
    ...value.entries.filter((entry) => !orderedSet.has(entry.entryId)),
  ];
}

function entryOrdersEqual(left: EntryCollectionValue, right: EntryCollectionValue): boolean {
  return left.worldbookOrder.length === right.worldbookOrder.length
    && left.regexOrder.length === right.regexOrder.length
    && left.worldbookOrder.every((entryId, index) => entryId === right.worldbookOrder[index])
    && left.regexOrder.every((entryId, index) => entryId === right.regexOrder[index]);
}

export function EntryWorkspace({ assets, editable, initialEntry, initialList, navigation }: EntryWorkspaceProps) {
  const coordinator = useDraftCoordinator();
  const assetController = useDraftAssets(assets);
  const listAdapter = useMemo(() => ({
    load: async () => {
      const loaded = await getEntryList(initialList.draftId);
      return { revision: loaded.revision, value: entryCollectionValue(loaded.entries) };
    },
    save: (value: EntryCollectionValue, expectedRevision: number) => reorderEntries({
      draftId: initialList.draftId,
      expectedRevision,
      worldbookOrder: value.worldbookOrder,
      regexOrder: value.regexOrder,
    }),
    // This section owns ordering. Entry labels/types can legitimately refresh
    // through an adjacent entry document without changing reorder semantics.
    equal: entryOrdersEqual,
  }), [initialList.draftId]);
  const listController = useDraftSection<EntryCollectionValue>('entries', {
    revision: initialList.revision,
    value: entryCollectionValue(initialList.entries),
  }, listAdapter);
  useDraftWebMcpStructuralAnchor('entries');
  useAutosave(listController);
  const [selected, setSelected] = useState(initialEntry);
  const selectedDraftSnapshot = useDraftSectionSnapshot<DraftEntryV1>(
    selected ? `entry:${selected.entryId}` : null,
  );
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | EntryType>('all');
  const [query, setQuery] = useState('');
  const [newType, setNewType] = useState<EntryType>('worldbook');
  const [newLabel, setNewLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<Readonly<{ kind: 'import' | 'delete'; message: string }> | null>(null);
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [entryListStale, setEntryListStale] = useState(false);
  const [entryCollectionMutationPending, setEntryCollectionMutationPending] = useState(false);
  const [batchSelection, setBatchSelection] = useState<ReadonlySet<string> | null>(null);
  const [batchPending, setBatchPending] = useState<'select' | 'delete' | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const batchButtonRef = useRef<HTMLButtonElement>(null);
  const batchDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const entryRequestSequence = useRef(0);
  const pendingListFocusRef = useRef<string | null>(null);
  const listValue = listController.snapshot.value;
  const assetItems = assetController.snapshot.value;
  const entries = useMemo(() => orderedEntryItems(listValue), [listValue]);
  const worldbookEntries = entries.filter((entry) => entry.type !== 'regex');
  const regexEntries = entries.filter((entry) => entry.type === 'regex');
  const visibleEntries = entries.filter((entry) => (
    (filter === 'all' || entry.type === filter)
    && entry.label.toLocaleLowerCase('zh-CN').includes(query.toLocaleLowerCase('zh-CN'))
  ));
  const visibleWorldbookEntries = visibleEntries.filter((entry) => entry.type !== 'regex');
  const visibleRegexEntries = visibleEntries.filter((entry) => entry.type === 'regex');
  const filterActive = filter !== 'all' || query !== '';
  const collectionDisabled = !editable
    || entryListStale
    || creating
    || importing
    || batchPending !== null
    || entryCollectionMutationPending;
  const batchMode = batchSelection !== null;
  const batchDisabled = collectionDisabled || listController.snapshot.state === 'conflict';
  const orderingDisabled = collectionDisabled || batchMode;
  const selectedBatchIds = visibleEntries
    .filter((entry) => batchSelection?.has(entry.entryId))
    .map((entry) => entry.entryId);

  useEffect(() => {
    const targetId = pendingListFocusRef.current;
    if (selected !== null || loading || targetId === null) return;
    pendingListFocusRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(targetId)
        ?? document.querySelector<HTMLElement>('.c-entries-browser__create input');
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [entries, loading, selected]);

  const entryAreaIssues = useAuthoringFieldIssues({ area: 'entries' });
  const authoritativeIssueCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of entryAreaIssues) {
      if (issue.locator.target.kind === 'entry') {
        const { entryId } = issue.locator.target;
        counts.set(entryId, (counts.get(entryId) ?? 0) + 1);
      }
    }
    return counts;
  }, [entryAreaIssues]);
  const selectedDraft = selectedDraftSnapshot?.value;
  const selectedLocalIssueCount = selectedDraft ? localEntryIssues(selectedDraft).length : 0;
  const issueCountFor = useCallback((entryId: string) => (
    (authoritativeIssueCounts.get(entryId) ?? 0)
    + (entryId === selected?.entryId ? selectedLocalIssueCount : 0)
  ), [authoritativeIssueCounts, selected?.entryId, selectedLocalIssueCount]);

  useEffect(() => {
    if (navigation?.entryId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      focusEditorElement(entryRegionIdForPointer(navigation?.focusPointer ?? null));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [navigation?.entryId, navigation?.focusPointer]);

  async function flushSelected() {
    if (!selected) return;
    const sectionId = `entry:${selected.entryId}`;
    const snapshot = coordinator.getSnapshot().sections[sectionId];
    if (snapshot && snapshot.generation !== snapshot.savedGeneration) await coordinator.flush(sectionId);
  }

  async function selectEntry(entryId: string) {
    if (entryId === selected?.entryId) {
      document.getElementById('entry-editor-title')?.focus({ preventScroll: true });
      return;
    }
    const requestSequence = ++entryRequestSequence.current;
    try {
      await flushSelected();
      if (requestSequence !== entryRequestSequence.current) return;
      // 立即卸载旧条目内容,避免继续向旧条目击键。
      setSelected(null);
      setLoading(true);
      setMessage(null);
      const nextEntry = await getEntry(initialList.draftId, entryId);
      if (requestSequence === entryRequestSequence.current) {
        setSelected(nextEntry);
        replaceEntryUrlParam(entryId);
        window.requestAnimationFrame(() => {
          document.getElementById('entry-editor-title')?.focus({ preventScroll: true });
        });
      }
    } catch (error) {
      if (requestSequence === entryRequestSequence.current) {
        setMessage(presentWorkshopAuthoringFailure(error, '无法读取条目'));
      }
    } finally {
      if (requestSequence === entryRequestSequence.current) setLoading(false);
    }
  }

  async function addEntry() {
    if (!newLabel || orderingDisabled) return;
    setMessage(null);
    setCreating(true);
    try {
      await flushSelected();
      let createdId = '';
      await listController.structural(async (expectedRevision) => {
        const created = await createEntry({
          draftId: initialList.draftId,
          expectedRevision,
          type: newType,
          label: newLabel,
        });
        createdId = created.entryId;
        return created;
      });
      setNewLabel('');
      if (createdId) await selectEntry(createdId);
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '无法创建条目'));
    } finally {
      setCreating(false);
    }
  }

  async function commitTavernImport(input: TavernJsonImportCommitInput): Promise<void> {
    if (importing) return;
    setMessage(null);
    setNotice(null);
    setImporting(true);
    try {
      await flushSelected();
      await listController.structural((expectedRevision) => importEntries({
        draftId: initialList.draftId,
        expectedRevision,
        mode: input.mode,
        entries: input.entries,
      }));
      const reloadFailed = listController.snapshot.state === 'conflict';
      setEntryListStale(reloadFailed);
      if (input.mode === 'replace') {
        entryRequestSequence.current += 1;
        pendingListFocusRef.current = '';
        setSelected(null);
        replaceEntryUrlParam(null);
      }
      setImportOpen(false);
      const successNotice = input.mode === 'replace'
        ? `已覆盖并导入 ${input.entries.length} 个条目。`
        : `已追加导入 ${input.entries.length} 个条目。`;
      setNotice({
        kind: 'import',
        message: reloadFailed
          ? '导入已提交，但条目列表刷新失败；请重新载入草稿后继续编辑。'
          : successNotice,
      });
    } finally {
      setImporting(false);
    }
  }

  async function uploadEntryImage(
    file: File,
    onProgress: (percentage: number) => void,
  ): Promise<string> {
    const path = `assets/image-${globalThis.crypto.randomUUID()}.webp`;
    let uploadedAssetId = '';
    await assetController.structural(async (expectedRevision) => {
      const outcome = await uploadAndAttachImage({
        file,
        draftId: assets.draftId,
        expectedRevision,
        operation: { kind: 'create', label: '条目图片', path },
        onProgress,
      });
      uploadedAssetId = outcome.attached.assetId;
      return { revision: outcome.attached.revision };
    });
    if (!uploadedAssetId) throw new Error('图片已上传，但无法读取资源标识');
    return uploadedAssetId;
  }

  function moveEntry(entryId: string, direction: -1 | 1) {
    if (orderingDisabled) return;
    const item = entries.find((entry) => entry.entryId === entryId);
    if (!item) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const order = item.type === 'regex' ? regexOrder : worldbookOrder;
    const next = moveByOffset(order, entryId, direction);
    if (!next) return;
    listController.update({
      ...listValue,
      worldbookOrder: item.type === 'regex' ? worldbookOrder : next,
      regexOrder: item.type === 'regex' ? next : regexOrder,
    });
  }

  function moveEntryTo(activeId: string, overId: string) {
    // A drag may have started just before a structural mutation disabled its
    // handle. Guard the callback as well as the control so a late drop cannot
    // dirty the pre-mutation collection while its authoritative reload lands.
    if (orderingDisabled) return;
    const activeEntry = entries.find((entry) => entry.entryId === activeId);
    const overEntry = entries.find((entry) => entry.entryId === overId);
    if (!activeEntry || !overEntry || (activeEntry.type === 'regex') !== (overEntry.type === 'regex')) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const next = reorderByIdentity(activeEntry.type === 'regex' ? regexOrder : worldbookOrder, activeId, overId);
    if (!next) return;
    listController.update({
      ...listValue,
      worldbookOrder: activeEntry.type === 'regex' ? worldbookOrder : next,
      regexOrder: activeEntry.type === 'regex' ? next : regexOrder,
    });
  }

  async function closeSelected() {
    setMessage(null);
    try {
      await flushSelected();
      entryRequestSequence.current += 1;
      if (selected) {
        pendingListFocusRef.current = entrySelectionControlId(selected.entryId);
      }
      setSelected(null);
      replaceEntryUrlParam(null);
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(
        error,
        '保存完成前无法返回列表',
      ));
    }
  }

  async function startBatchSelection() {
    if (orderingDisabled || batchDisabled || loading) return;
    setBatchPending('select');
    setMessage(null);
    setNotice(null);
    try {
      await flushSelected();
      entryRequestSequence.current += 1;
      setSelected(null);
      replaceEntryUrlParam(null);
      setBatchSelection(new Set());
      window.requestAnimationFrame(() => {
        document.getElementById('entry-select-all')?.focus({ preventScroll: true });
      });
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '保存完成前无法批量选择'));
    } finally {
      setBatchPending(null);
    }
  }

  function exitBatchSelection() {
    setBatchSelection(null);
    window.requestAnimationFrame(() => {
      batchButtonRef.current?.focus({ preventScroll: true });
    });
  }

  function toggleBatchEntry(entryId: string) {
    if (batchDisabled || batchDeleteOpen) return;
    setBatchSelection((current) => {
      if (current === null) return null;
      const next = new Set(current);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  }

  async function removeBatchEntries() {
    if (batchDisabled || selectedBatchIds.length === 0) return;
    const entryIds = selectedBatchIds;
    setBatchPending('delete');
    setMessage(null);
    setNotice(null);
    try {
      await listController.structural((expectedRevision) => deleteEntries({
        draftId: initialList.draftId,
        expectedRevision,
        entryIds,
      }));
      const reloadFailed = coordinator.getSnapshot().blocked;
      setEntryListStale(reloadFailed);
      setBatchSelection(null);
      setNotice({
        kind: 'delete',
        message: reloadFailed
          ? '删除已完成，但条目列表刷新失败；请重新载入草稿后继续编辑。'
          : `已删除 ${entryIds.length} 个条目。`,
      });
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '无法删除所选条目'));
    } finally {
      setBatchDeleteOpen(false);
      setBatchPending(null);
    }
  }

  function handleDeleted(deletedEntryId: string) {
    const deletedIndex = visibleEntries.findIndex(({ entryId }) => entryId === deletedEntryId);
    const fallback = visibleEntries[deletedIndex + 1]
      ?? visibleEntries[deletedIndex - 1]
      ?? null;
    pendingListFocusRef.current = fallback
      ? entrySelectionControlId(fallback.entryId)
      : '';
    entryRequestSequence.current += 1;
    setSelected(null);
    replaceEntryUrlParam(null);
  }

  const selectedLabel = selected
    ? entries.find((entry) => entry.entryId === selected.entryId)?.label ?? null
    : null;
  const newEntryPlaceholder = newType === 'character'
    ? '例如：雪见'
    : newType === 'regex'
      ? '例如：清理多余空行'
      : '例如：北境传说';

  return (
    <section className="c-entries" aria-labelledby="entries-title">
      <header className="c-entries-head">
        <div className="c-entries-head__copy">
          <h2 id="entries-title">内容条目</h2>
          <Badge variant="outline">{entries.length}</Badge>
          <WorkshopHelpHint label="内容条目">
            管理世界书、角色与正则条目，拖拽调整顺序。
          </WorkshopHelpHint>
        </div>
        {!batchMode ? (
          <div className="c-entries-head__actions">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={orderingDisabled}
              onClick={() => {
                setMessage(null);
                setNotice(null);
                setImportOpen(true);
              }}
            >
              导入 Tavern JSON
            </Button>
          </div>
        ) : null}
      </header>
      {notice ? (
        <p className="c-entries-notice" role="status" aria-label={notice.kind === 'import' ? '导入结果' : '条目操作结果'}>{notice.message}</p>
      ) : null}
      {message ? <p role="alert" className="c-entries-alert">{message}</p> : null}
      <div className={cn('c-entries-layout', (selected || loading) && 'has-selection')}>
        <aside id="entry-browser" className="c-entries-browser c-panel" tabIndex={-1}>
          {!batchMode ? (
            <div className="c-entries-browser__create">
              <NativeSelect aria-label="新条目类型" value={newType} disabled={orderingDisabled} onChange={(event) => setNewType(event.currentTarget.value as EntryType)}>
                <NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
              </NativeSelect>
              <Input aria-label="新条目名称" value={newLabel} maxLength={newType === 'regex' ? WORKSHOP_DISPLAY_LABEL_MAX_LENGTH : WORKSHOP_IMAGE_NAME_MAX_LENGTH} disabled={orderingDisabled} placeholder={newEntryPlaceholder} onChange={(event) => setNewLabel(event.currentTarget.value)} />
              <Button type="button" disabled={!newLabel || orderingDisabled} onClick={() => void addEntry()}>{creating ? '正在创建…' : '创建'}</Button>
            </div>
          ) : null}
          <div className="c-entries-browser__filters">
            <Input value={query} placeholder="搜索条目" aria-label="搜索条目" disabled={batchPending !== null || batchDeleteOpen} onChange={(event) => {
              setQuery(event.currentTarget.value);
              if (batchMode) setBatchSelection(new Set());
            }} />
            <NativeSelect value={filter} aria-label="条目类型筛选" disabled={batchPending !== null || batchDeleteOpen} onChange={(event) => {
              setFilter(event.currentTarget.value as typeof filter);
              if (batchMode) setBatchSelection(new Set());
            }}>
              <NativeSelectOption value="all">全部类型</NativeSelectOption><NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="c-entries-batch" aria-label="条目批量操作">
            {batchMode ? (
              <>
                <Field orientation="horizontal" className="c-entries-batch__select-all">
                  <Checkbox
                    id="entry-select-all"
                    aria-label="全选当前结果"
                    checked={selectedBatchIds.length === 0 ? false : selectedBatchIds.length === visibleEntries.length ? true : 'indeterminate'}
                    disabled={batchDisabled || visibleEntries.length === 0}
                    onCheckedChange={(checked) => setBatchSelection(new Set(checked === true ? visibleEntries.map((entry) => entry.entryId) : []))}
                  />
                  <FieldLabel htmlFor="entry-select-all">
                    <span className="c-entries-batch__full-label">全选当前结果</span>
                    <span className="c-entries-batch__compact-label">全选</span>
                  </FieldLabel>
                </Field>
                <span className="c-entries-batch__count" role="status">已选 {selectedBatchIds.length} 项</span>
                <div className="c-entries-batch__actions">
                  <Button
                    ref={batchDeleteButtonRef}
                    size="sm"
                    type="button"
                    variant="destructive"
                    disabled={batchDisabled || selectedBatchIds.length === 0}
                    onClick={() => setBatchDeleteOpen(true)}
                  >
                    <Trash2 aria-hidden="true" data-icon="inline-start" />
                    删除所选（{selectedBatchIds.length}）
                  </Button>
                  <Button size="sm" type="button" variant="ghost" aria-label="退出批量选择" disabled={batchPending !== null} onClick={exitBatchSelection}>
                    <span className="c-entries-batch__full-label">退出批量选择</span>
                    <span className="c-entries-batch__compact-label">退出</span>
                  </Button>
                </div>
              </>
            ) : (
              <Button
                ref={batchButtonRef}
                size="sm"
                type="button"
                variant="ghost"
                disabled={orderingDisabled || batchDisabled || loading || visibleEntries.length === 0}
                onClick={() => void startBatchSelection()}
              >
                <ListChecks aria-hidden="true" data-icon="inline-start" />
                {batchPending === 'select' ? '正在保存…' : '批量选择'}
              </Button>
            )}
          </div>
          <div id="entry-order-list" tabIndex={-1}>
            {visibleEntries.length === 0 ? <p className="c-entries-browser__empty">没有匹配的条目。</p> : (
              <>
                {batchMode ? (
                  <p className="c-entries-hint">更改搜索或筛选会清空选择。</p>
                ) : filterActive ? (
                  <p className="c-entries-hint">筛选状态下排序作用于完整列表</p>
                ) : null}
                <div className="c-entries-order-groups">
                  {visibleWorldbookEntries.length > 0 ? (
                    <EntryOrderGroup
                      allEntries={worldbookEntries}
                      contextId="worldbook-entry-order-sortable"
                      disabled={batchMode ? batchDisabled : collectionDisabled}
                      entries={visibleWorldbookEntries}
                      selectedEntryId={selected?.entryId ?? null}
                      selection={batchSelection}
                      title="世界书与角色顺序"
                      issueCountFor={issueCountFor}
                      onMove={moveEntry}
                      onReorder={moveEntryTo}
                      onSelect={selectEntry}
                      onToggle={toggleBatchEntry}
                    />
                  ) : null}
                  {visibleRegexEntries.length > 0 ? (
                    <EntryOrderGroup
                      allEntries={regexEntries}
                      contextId="regex-entry-order-sortable"
                      disabled={batchMode ? batchDisabled : collectionDisabled}
                      entries={visibleRegexEntries}
                      selectedEntryId={selected?.entryId ?? null}
                      selection={batchSelection}
                      title="Regex 顺序"
                      issueCountFor={issueCountFor}
                      onMove={moveEntry}
                      onReorder={moveEntryTo}
                      onSelect={selectEntry}
                      onToggle={toggleBatchEntry}
                    />
                  ) : null}
                </div>
              </>
            )}
            {listController.snapshot.message ? <p role="alert" className="c-entries-alert">{listController.snapshot.message}</p> : null}
          </div>
        </aside>
        <div className="c-entries-detail">
          {selected ? (
            <>
              <div className="c-entries-detail__bar">
                <EditorBackButton
                  className="c-entries-detail__back"
                  onClick={() => void closeSelected()}
                />
                {selectedLabel ? <span className="c-entries-detail__name c-truncate">{selectedLabel}</span> : null}
              </div>
              <EntryEditor
                key={selected.entryId}
                assets={assetItems}
                editable={editable && !entryListStale && !importing && batchPending === null}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                onDeleted={handleDeleted}
                onEntryCollectionMutationPendingChange={setEntryCollectionMutationPending}
                onUploadImage={uploadEntryImage}
                textPosition={navigation?.textPosition ?? null}
              />
            </>
          ) : loading ? (
            <div className="c-entries-skeleton" role="status">
              <span className="c-skeleton c-entries-skeleton__title" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__line" />
              <span className="c-skeleton c-entries-skeleton__block" />
              <span className="c-entries-sr">正在读取条目…</span>
            </div>
          ) : (
            <div className="c-empty">
              <p className="c-empty__description">选择一个条目开始编辑。</p>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (batchPending !== 'delete') setBatchDeleteOpen(open);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = batchDeleteButtonRef.current ?? batchButtonRef.current;
          if (target && !target.disabled) target.focus({ preventScroll: true });
          else document.getElementById('entry-browser')?.focus({ preventScroll: true });
        }}
        title={`删除所选的 ${selectedBatchIds.length} 个条目？`}
        description="删除后无法撤销，仅影响当前草稿；图片资源和已发布的历史版本会保留。"
        confirmLabel={`删除 ${selectedBatchIds.length} 个条目`}
        destructive
        busy={batchDisabled || selectedBatchIds.length === 0}
        onConfirm={() => void removeBatchEntries()}
      />
      <TavernJsonImportDialog
        existingEntries={entries.map((entry) => ({
          type: entry.type,
          localId: entry.localId,
        }))}
        importing={importing}
        open={importOpen}
        onImport={commitTavernImport}
        onOpenChange={setImportOpen}
      />
    </section>
  );
}
