'use client';

import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { cn } from '@daoyuan/ui/cn';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { ListChecks, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type {
  EditorNavigationState,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEntryListV1,
  WorkshopAuthoringEntryReadModelV1,
} from '@/modules/authoring/domain';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  type DraftEntryV1,
} from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import {
  moveByOffset,
  reorderByIdentity,
} from '../../components/sortable-list';
import { ConfirmDialog } from '../../components/confirm-dialog';
import {
  createEntry,
  deleteEntries,
  disableEntryRecursion,
  getEntry,
  getEntryList,
  importEntries,
  reorderEntries,
} from '../../api/entries';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import {
  useAutosave,
  useDraftCoordinator,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { EditorBackButton } from '../EditorBackButton';
import {
  entryRegionIdForPointer,
  focusEditorElement,
} from '../navigation';
import { useEntryImageUpload } from './use-entry-image-upload';
import { EntryEditor } from './EntryEditor';
import { EntryOrderGroup, entrySelectionControlId, type EntryListItem } from './EntryOrderGroup';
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
  const { assetController, uploadEntryImage } = useEntryImageUpload(assets);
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
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | EntryType>('all');
  const [query, setQuery] = useState('');
  const [newType, setNewType] = useState<EntryType>('worldbook');
  const [newLabel, setNewLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<Readonly<{ kind: 'import' | 'delete' | 'recursion'; message: string }> | null>(null);
  const [creating, setCreating] = useState(false);
  const [closingRecursion, setClosingRecursion] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [entryListStale, setEntryListStale] = useState(false);
  const [entryCollectionMutationPending, setEntryCollectionMutationPending] = useState(false);
  const [batchSelection, setBatchSelection] = useState<ReadonlySet<string> | null>(null);
  const [batchPending, setBatchPending] = useState<'select' | 'delete' | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const batchButtonRef = useRef<HTMLButtonElement>(null);
  const batchDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const browserRef = useRef<HTMLElement>(null);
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

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    const browser = browserRef.current;
    if (!workspace || !browser) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      if (getComputedStyle(browser).position !== 'sticky' || browser.getClientRects().length === 0) {
        browser.style.removeProperty('--entry-browser-viewport-offset');
        return;
      }
      // The normal-flow top and the stuck top differ, especially while details load.
      const offset = `${Math.max(0, Math.ceil(browser.getBoundingClientRect().top))}px`;
      if (browser.style.getPropertyValue('--entry-browser-viewport-offset') !== offset) {
        browser.style.setProperty('--entry-browser-viewport-offset', offset);
      }
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };
    const onScroll = (event: Event) => {
      if (event.target === browser) return;
      if (event.target instanceof Element && !event.target.contains(browser)) return;
      schedule();
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    observer?.observe(workspace);
    observer?.observe(browser);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', schedule);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      browser.style.removeProperty('--entry-browser-viewport-offset');
    };
  }, []);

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
  const issueCountFor = useCallback((entryId: string) => (
    authoritativeIssueCounts.get(entryId) ?? 0
  ), [authoritativeIssueCounts]);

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

  async function closeRecursionForAllEntries() {
    if (closingRecursion) return;
    setClosingRecursion(true);
    setMessage(null);
    setNotice(null);
    try {
      await flushSelected();
      await listController.structural(
        (expectedRevision) => disableEntryRecursion({
          draftId: initialList.draftId,
          expectedRevision,
        }),
        selected ? [`entry:${selected.entryId}`] : [],
      );
      setNotice({ kind: 'recursion', message: '已关闭所有条目的递归激活。' });
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '无法关闭条目递归'));
    } finally {
      setClosingRecursion(false);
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

  const operationError = message ?? (entryListStale ? null : listController.snapshot.message);
  const selectedLabel = selected
    ? entries.find((entry) => entry.entryId === selected.entryId)?.label ?? null
    : null;
  const newEntryPlaceholder = newType === 'character'
    ? '例如：雪见'
    : newType === 'regex'
      ? '例如：清理多余空行'
      : '例如：北境传说';

  return (
    <section ref={workspaceRef} className="c-entries" aria-labelledby="entries-title">
      <header className="c-entries-head">
        <div className="c-entries-head__copy">
          <h2 id="entries-title">内容条目</h2>
          <Badge variant="outline">{entries.length}</Badge>
          <WorkshopHelpHint label="内容条目">
            管理世界书、角色与正则条目，拖拽调整顺序。
          </WorkshopHelpHint>
        </div>
        <div className="c-entries-head__actions">
          <FeedbackStatus
            className="c-entries-head__feedback"
            label={operationError ? '条目操作' : notice?.kind === 'import' ? '导入结果' : '条目操作结果'}
            message={operationError ?? notice?.message ?? listController.snapshot.message}
            tone={operationError ? 'error' : entryListStale ? 'warning' : 'success'}
          />
          {!batchMode ? (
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
          ) : null}
        </div>
      </header>
      <div className={cn('c-entries-layout', (selected || loading) && 'has-selection')}>
        <aside ref={browserRef} id="entry-browser" className="c-entries-browser c-panel" tabIndex={-1}>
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
                closeAllRecursionPending={closingRecursion}
                editable={editable && !entryListStale && !importing && batchPending === null}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                onCloseAllRecursion={() => void closeRecursionForAllEntries()}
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
