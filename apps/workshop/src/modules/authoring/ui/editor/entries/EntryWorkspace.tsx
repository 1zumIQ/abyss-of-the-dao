'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type {
  EditorNavigationState,
  EditorTextPosition,
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringEntryListV1,
  WorkshopAuthoringEntryReadModelV1,
} from '@/modules/authoring/domain';
import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  AccessibleSortableItem,
  AccessibleSortableList,
  moveByOffset,
  reorderByIdentity,
} from '../../components/sortable-list';
import {
  convertEntry,
  createEntry,
  createPortraitVariant,
  deleteEntry,
  deletePortraitVariant,
  getEntry,
  getEntryList,
  reorderEntries,
  updateEntry,
} from '../../api';
import { useAutosave, useDraftCoordinator, useDraftSection } from '../../state';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { RegexFields, WorldbookFields } from './EntryFields';
import { localEntryIssues } from '../local-validation';
import {
  entryRegionIdForPointer,
  entryFieldIdForPointer,
  focusEditorElement,
  focusTextPosition,
} from '../navigation';

type EntryType = DraftEntryV1['type'];

const TYPE_COPY: Readonly<Record<EntryType, string>> = {
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
};

interface EntryEditorProps {
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  editable: boolean;
  focusPointer: string | null;
  initial: WorkshopAuthoringEntryReadModelV1;
  onDeleted: () => void;
  textPosition: EditorTextPosition | null;
}

function EntryEditor({
  assets,
  editable,
  focusPointer,
  initial,
  onDeleted,
  textPosition,
}: EntryEditorProps) {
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
  const entry = controller.snapshot.value;
  const [variantLabel, setVariantLabel] = useState('');
  const [pending, setPending] = useState<'delete' | 'convert' | 'variant' | null>(null);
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

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const target = focusTargetId ? document.getElementById(focusTargetId) : null;
      if (target instanceof HTMLTextAreaElement && textPosition) {
        focusTextPosition(target, textPosition);
        return;
      }
      focusEditorElement(focusTargetId);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusTargetId, textPosition]);

  async function removeEntry() {
    if (pending) return;
    if (!window.confirm('删除当前条目？已发布的历史版本不会改变。')) return;
    setPending('delete');
    try {
      await controller.structural(
        (expectedRevision) => deleteEntry({ draftId: initial.draftId, entryId: initial.entryId, expectedRevision }),
        ['entries'],
      );
      onDeleted();
    } finally {
      setPending(null);
    }
  }

  async function convert(targetType: 'worldbook' | 'character') {
    if (pending) return;
    const displayName = targetType === 'character'
      ? window.prompt('角色显示名称', entry.type === 'worldbook' ? entry.content.comment : '')
      : undefined;
    if (targetType === 'character' && !displayName) return;
    setPending('convert');
    try {
      await controller.structural(
        (expectedRevision) => convertEntry({
          draftId: initial.draftId,
          entryId: initial.entryId,
          expectedRevision,
          targetType,
          ...(displayName ? { displayName } : {}),
        }),
        [`entry:${initial.entryId}`, 'entries'],
      );
    } finally {
      setPending(null);
    }
  }

  async function addVariant() {
    if (!variantLabel || pending) return;
    setPending('variant');
    try {
      await controller.structural(
        (expectedRevision) => createPortraitVariant({
          draftId: initial.draftId,
          entryId: initial.entryId,
          expectedRevision,
          label: variantLabel,
        }),
        [`entry:${initial.entryId}`],
      );
      setVariantLabel('');
    } finally {
      setPending(null);
    }
  }

  async function removeVariant(variantId: string) {
    if (pending) return;
    setPending('variant');
    try {
      await controller.structural(
        (expectedRevision) => deletePortraitVariant({
          draftId: initial.draftId,
          entryId: initial.entryId,
          variantId,
          expectedRevision,
        }),
        [`entry:${initial.entryId}`],
      );
    } finally {
      setPending(null);
    }
  }

  function touchField(event: FormEvent<HTMLElement>) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.id) return;
    setTouchedFieldIds((current) => new Set(current).add(target.id));
  }

  return (
    <article
      className="c-entry-editor"
      aria-labelledby="entry-editor-title"
      onChangeCapture={touchField}
      onInputCapture={touchField}
    >
      <header className="c-entry-editor__heading">
        <div>
          <Badge variant="outline">{TYPE_COPY[entry.type]}</Badge>
          <h3 id="entry-editor-title">
            {entry.type === 'regex' ? entry.content.scriptName : entry.type === 'character' ? entry.content.displayName : entry.content.comment}
          </h3>
          <p>稳定条目身份 <code>{initial.entryId}</code></p>
        </div>
        <div>
          {entry.type === 'worldbook' ? <Button type="button" size="sm" variant="outline" disabled={!editable || pending !== null} onClick={() => void convert('character').catch(() => undefined)}>{pending === 'convert' ? '正在转换…' : '转换为角色'}</Button> : null}
          {entry.type === 'character' ? <Button type="button" size="sm" variant="outline" disabled={!editable || pending !== null} onClick={() => void convert('worldbook').catch(() => undefined)}>{pending === 'convert' ? '正在转换…' : '转换为世界书'}</Button> : null}
          <Button type="button" size="sm" variant="destructive" disabled={!editable || pending !== null} onClick={() => void removeEntry().catch(() => undefined)}>{pending === 'delete' ? '正在删除…' : '删除条目'}</Button>
        </div>
      </header>

      {authoritativeIssues.length > 0 || localIssues.length > 0 ? (
        <div className="c-entry-local-issues" role="status" aria-live="polite">
          <strong>{authoritativeIssues.length > 0 ? '当前条目问题' : '当前字段提示'}</strong>
          <ul>
            {authoritativeIssues.map((issue) => {
              const fieldId = entryFieldIdForPointer(entry, idPrefix, issue.pointer);
              return (
                <li key={`authoritative:${issue.pointer}:${issue.message}`}>
                  <button type="button" onClick={() => focusEditorElement(fieldId)}>{issue.message}</button>
                </li>
              );
            })}
            {localIssues.map((issue) => (
              <li key={`${issue.pointer}:${issue.message}`}>
                <button type="button" onClick={() => focusEditorElement(issue.fieldId)}>{issue.message}</button>
              </li>
            ))}
          </ul>
          {localIssues.length > 0 ? <span>即时 Schema 反馈不会创建完整校验。</span> : null}
        </div>
      ) : null}

      {entry.type === 'worldbook' ? (
        <WorldbookFields
          idPrefix={idPrefix}
          content={entry.content}
          disabled={!editable}
          focusTargetId={focusTargetId}
          textPosition={textPosition}
          onChange={(content) => controller.update({ type: 'worldbook', content })}
        />
      ) : entry.type === 'regex' ? (
        <RegexFields
          idPrefix={idPrefix}
          content={entry.content}
          disabled={!editable}
          focusTargetId={focusTargetId}
          textPosition={textPosition}
          onChange={(content) => controller.update({ type: 'regex', content })}
        />
      ) : (
        <div className="c-character-editor">
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-display-name`}>角色显示名称</FieldLabel>
            <Input id={`${idPrefix}-display-name`} value={entry.content.displayName} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} onChange={(event) => controller.update({ ...entry, content: { ...entry.content, displayName: event.currentTarget.value } })} />
          </Field>
          <section className="c-character-portraits" aria-labelledby={`entry-${initial.entryId}-portraits`}>
            <h4 id={`entry-${initial.entryId}-portraits`}>角色肖像</h4>
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-portrait`}>主肖像</FieldLabel>
              <NativeSelect
                id={`${idPrefix}-portrait`}
                value={entry.content.portrait ?? ''}
                disabled={!editable}
                onChange={(event) => controller.update({ ...entry, content: { ...entry.content, portrait: event.currentTarget.value || null } })}
              >
                <NativeSelectOption value="">不设置</NativeSelectOption>
                {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
              </NativeSelect>
              <FieldDescription>只选择当前草稿的逻辑资源；URL 与内容哈希由平台管理。</FieldDescription>
            </Field>
            <div className="c-portrait-variants">
              {entry.content.portraitVariants.map((variant, index) => (
                <div key={variant.id} className="c-portrait-variant">
                  <Input
                    id={`${idPrefix}-portrait-variant-${index}-label`}
                    aria-label={`肖像变体 ${index + 1} 名称`}
                    value={variant.label}
                    maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}
                    disabled={!editable}
                    onChange={(event) => controller.update({
                      ...entry,
                      content: {
                        ...entry.content,
                        portraitVariants: entry.content.portraitVariants.map((candidate) => candidate.id === variant.id ? { ...candidate, label: event.currentTarget.value } : candidate),
                      },
                    })}
                  />
                  <NativeSelect
                    id={`${idPrefix}-portrait-variant-${index}-image`}
                    aria-label={`肖像变体 ${index + 1} 图片`}
                    value={variant.image ?? ''}
                    disabled={!editable}
                    onChange={(event) => controller.update({
                      ...entry,
                      content: {
                        ...entry.content,
                        portraitVariants: entry.content.portraitVariants.map((candidate) => candidate.id === variant.id ? { ...candidate, image: event.currentTarget.value || null } : candidate),
                      },
                    })}
                  >
                    <NativeSelectOption value="">不设置</NativeSelectOption>
                    {assets.map((asset) => <NativeSelectOption key={asset.assetId} value={asset.assetId}>{asset.label} · {asset.path}</NativeSelectOption>)}
                  </NativeSelect>
                  <Button type="button" size="sm" variant="ghost" disabled={!editable || pending !== null} onClick={() => void removeVariant(variant.id).catch(() => undefined)}>删除变体</Button>
                  <small>平台变体 ID：{variant.id}</small>
                </div>
              ))}
              <div className="c-portrait-variant c-portrait-variant--new">
                <Input aria-label="新肖像变体名称" value={variantLabel} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} placeholder="新变体名称" onChange={(event) => setVariantLabel(event.currentTarget.value)} />
                <Button type="button" size="sm" variant="outline" disabled={!editable || !variantLabel || pending !== null} onClick={() => void addVariant().catch(() => undefined)}>{pending === 'variant' ? '正在处理…' : '添加变体'}</Button>
              </div>
            </div>
          </section>
          <section aria-labelledby={`entry-${initial.entryId}-worldbook`}>
            <div className="c-entry-subheading"><h4 id={`entry-${initial.entryId}-worldbook`}>角色世界书字段</h4><p>复用与普通世界书完全相同的字段结构。</p></div>
            <WorldbookFields
              idPrefix={`${idPrefix}-worldbook`}
              content={entry.content.worldbook}
              disabled={!editable}
              focusTargetId={focusTargetId}
              textPosition={textPosition}
              onChange={(worldbook) => controller.update({ ...entry, content: { ...entry.content, worldbook } })}
            />
          </section>
        </div>
      )}

      <details className="c-entry-json-preview">
        <summary>查看只读结构化预览</summary>
        <pre>{JSON.stringify(entry, null, 2)}</pre>
      </details>
      {controller.snapshot.message ? <p className="c-inline-message c-inline-message--error">{controller.snapshot.message}</p> : null}
    </article>
  );
}

export interface EntryWorkspaceProps {
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  editable: boolean;
  initialEntry: WorkshopAuthoringEntryReadModelV1 | null;
  initialList: WorkshopAuthoringEntryListV1;
  navigation?: Pick<EditorNavigationState, 'entryId' | 'focusPointer' | 'textPosition'>;
}

type EntryListItem = WorkshopAuthoringEntryListV1['entries'][number];

interface EntryOrderGroupProps {
  allEntries: readonly EntryListItem[];
  contextId: string;
  disabled: boolean;
  entries: readonly EntryListItem[];
  selectedEntryId: string | null;
  title: string;
  onMove: (entryId: string, direction: -1 | 1) => void | Promise<void>;
  onReorder: (activeId: string, overId: string) => void | Promise<void>;
  onSelect: (entryId: string) => void | Promise<void>;
}

function EntryOrderGroup({
  allEntries,
  contextId,
  disabled,
  entries,
  selectedEntryId,
  title,
  onMove,
  onReorder,
  onSelect,
}: EntryOrderGroupProps) {
  const getEntrySortLabel = useCallback((entryId: string) => {
    const entry = allEntries.find((candidate) => candidate.entryId === entryId);
    return entry ? `${TYPE_COPY[entry.type]} ${entry.label}` : '条目';
  }, [allEntries]);
  const titleId = `${contextId}-title`;

  return (
    <section className="c-entry-order-group" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      <AccessibleSortableList
        contextId={contextId}
        getItemLabel={getEntrySortLabel}
        items={entries.map((entry) => entry.entryId)}
        onReorder={onReorder}
      >
        <ol className="c-entry-list">
          {entries.map((entry) => {
            const typeIndex = allEntries.findIndex((candidate) => candidate.entryId === entry.entryId);
            return (
              <AccessibleSortableItem
                key={entry.entryId}
                id={entry.entryId}
                className={selectedEntryId === entry.entryId ? 'is-selected' : undefined}
                disabled={disabled}
              >
                {({ attributes, listeners, setActivatorNodeRef }) => (
                  <>
                    <button type="button" onClick={() => void onSelect(entry.entryId)}>
                      <span>{TYPE_COPY[entry.type]}</span><strong>{entry.label}</strong>
                    </button>
                    <div>
                      <Button
                        ref={setActivatorNodeRef}
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="c-sortable-handle"
                        {...attributes}
                        {...listeners}
                        aria-label={`拖动排序 ${entry.label}`}
                        disabled={disabled}
                      >↕</Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`上移 ${entry.label}`} disabled={disabled || typeIndex === 0} onClick={() => void onMove(entry.entryId, -1)}>↑</Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`下移 ${entry.label}`} disabled={disabled || typeIndex === allEntries.length - 1} onClick={() => void onMove(entry.entryId, 1)}>↓</Button>
                    </div>
                  </>
                )}
              </AccessibleSortableItem>
            );
          })}
        </ol>
      </AccessibleSortableList>
    </section>
  );
}

export function EntryWorkspace({ assets, editable, initialEntry, initialList, navigation }: EntryWorkspaceProps) {
  const coordinator = useDraftCoordinator();
  const listAdapter = useMemo(() => ({
    load: async () => {
      const loaded = await getEntryList(initialList.draftId);
      return { revision: loaded.revision, value: loaded.entries };
    },
    save: async (_value: WorkshopAuthoringEntryListV1['entries'], expectedRevision: number) => ({ revision: expectedRevision, changed: false }),
  }), [initialList.draftId]);
  const listController = useDraftSection<WorkshopAuthoringEntryListV1['entries']>('entries', {
    revision: initialList.revision,
    value: initialList.entries,
  }, listAdapter);
  const [selected, setSelected] = useState(initialEntry);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | EntryType>('all');
  const [query, setQuery] = useState('');
  const [newType, setNewType] = useState<EntryType>('worldbook');
  const [newLabel, setNewLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pendingListAction, setPendingListAction] = useState<'create' | 'reorder' | null>(null);
  const entryRequestSequence = useRef(0);
  const entries = listController.snapshot.value;
  const worldbookEntries = entries.filter((entry) => entry.type !== 'regex');
  const regexEntries = entries.filter((entry) => entry.type === 'regex');
  const visibleEntries = entries.filter((entry) => (
    (filter === 'all' || entry.type === filter)
    && entry.label.toLocaleLowerCase('zh-CN').includes(query.toLocaleLowerCase('zh-CN'))
  ));
  const visibleWorldbookEntries = visibleEntries.filter((entry) => entry.type !== 'regex');
  const visibleRegexEntries = visibleEntries.filter((entry) => entry.type === 'regex');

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
    const requestSequence = ++entryRequestSequence.current;
    try {
      await flushSelected();
      setLoading(true);
      setMessage(null);
      const nextEntry = await getEntry(initialList.draftId, entryId);
      if (requestSequence === entryRequestSequence.current) setSelected(nextEntry);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法读取条目');
    } finally {
      setLoading(false);
    }
  }

  async function addEntry() {
    if (!newLabel || pendingListAction) return;
    setMessage(null);
    setPendingListAction('create');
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
      setMessage(error instanceof Error ? error.message : '无法创建条目');
    } finally {
      setPendingListAction(null);
    }
  }

  async function persistEntryOrder(
    worldbookOrder: readonly string[],
    regexOrder: readonly string[],
  ) {
    if (pendingListAction) return;
    setMessage(null);
    setPendingListAction('reorder');
    try {
      await flushSelected();
      await listController.structural((expectedRevision) => reorderEntries({
        draftId: initialList.draftId,
        expectedRevision,
        worldbookOrder,
        regexOrder,
      }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法调整条目顺序');
    } finally {
      setPendingListAction(null);
    }
  }

  async function moveEntry(entryId: string, direction: -1 | 1) {
    const item = entries.find((entry) => entry.entryId === entryId);
    if (!item) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const order = item.type === 'regex' ? regexOrder : worldbookOrder;
    const next = moveByOffset(order, entryId, direction);
    if (!next) return;
    await persistEntryOrder(
      item.type === 'regex' ? worldbookOrder : next,
      item.type === 'regex' ? next : regexOrder,
    );
  }

  async function moveEntryTo(activeId: string, overId: string) {
    const activeEntry = entries.find((entry) => entry.entryId === activeId);
    const overEntry = entries.find((entry) => entry.entryId === overId);
    if (!activeEntry || !overEntry || (activeEntry.type === 'regex') !== (overEntry.type === 'regex')) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const next = reorderByIdentity(activeEntry.type === 'regex' ? regexOrder : worldbookOrder, activeId, overId);
    if (!next) return;
    await persistEntryOrder(
      activeEntry.type === 'regex' ? worldbookOrder : next,
      activeEntry.type === 'regex' ? next : regexOrder,
    );
  }

  async function closeSelected() {
    setMessage(null);
    try {
      await flushSelected();
      entryRequestSequence.current += 1;
      setSelected(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存完成前无法返回列表');
    }
  }

  return (
    <section className="c-editor-panel c-entry-workspace" aria-labelledby="entries-title">
      <div className="c-editor-panel__heading">
        <div><p>区域 2 / 6</p><h2 id="entries-title">内容条目</h2><span>一次编辑一个条目；表单是正文的唯一写入口。</span></div>
        <Badge variant="outline">{entries.length}</Badge>
      </div>
      <div className={`l-entry-workspace${selected ? ' has-selection' : ''}`}>
        <aside id="entry-browser" className="c-entry-browser" tabIndex={-1}>
          <div className="c-entry-browser__create">
            <NativeSelect aria-label="新条目类型" value={newType} disabled={!editable || pendingListAction !== null} onChange={(event) => setNewType(event.currentTarget.value as EntryType)}>
              <NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
            </NativeSelect>
            <Input aria-label="新条目名称" value={newLabel} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable || pendingListAction !== null} placeholder="新条目名称" onChange={(event) => setNewLabel(event.currentTarget.value)} />
            <Button type="button" size="sm" disabled={!editable || !newLabel || pendingListAction !== null} onClick={() => void addEntry()}>{pendingListAction === 'create' ? '正在创建…' : '新建'}</Button>
          </div>
          <div className="c-entry-browser__filters">
            <Input value={query} placeholder="搜索条目" aria-label="搜索条目" onChange={(event) => setQuery(event.currentTarget.value)} />
            <NativeSelect value={filter} aria-label="条目类型筛选" onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}>
              <NativeSelectOption value="all">全部类型</NativeSelectOption><NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
            </NativeSelect>
          </div>
          <div id="entry-order-list" tabIndex={-1}>
            {visibleEntries.length === 0 ? <p className="c-entry-browser__empty">没有匹配的条目。</p> : (
              <div className="c-entry-order-groups">
                {visibleWorldbookEntries.length > 0 ? (
                  <EntryOrderGroup
                    allEntries={worldbookEntries}
                    contextId="worldbook-entry-order-sortable"
                    disabled={!editable || pendingListAction !== null}
                    entries={visibleWorldbookEntries}
                    selectedEntryId={selected?.entryId ?? null}
                    title="世界书与角色顺序"
                    onMove={moveEntry}
                    onReorder={moveEntryTo}
                    onSelect={selectEntry}
                  />
                ) : null}
                {visibleRegexEntries.length > 0 ? (
                  <EntryOrderGroup
                    allEntries={regexEntries}
                    contextId="regex-entry-order-sortable"
                    disabled={!editable || pendingListAction !== null}
                    entries={visibleRegexEntries}
                    selectedEntryId={selected?.entryId ?? null}
                    title="Regex 顺序"
                    onMove={moveEntry}
                    onReorder={moveEntryTo}
                    onSelect={selectEntry}
                  />
                ) : null}
              </div>
            )}
          </div>
        </aside>
        <div className="c-entry-detail">
          {selected ? (
            <>
              <Button type="button" size="sm" variant="ghost" className="c-entry-detail__back" onClick={() => void closeSelected()}>← 返回条目列表</Button>
              <EntryEditor
                key={selected.entryId}
                assets={assets}
                editable={editable}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                onDeleted={() => setSelected(null)}
                textPosition={navigation?.textPosition ?? null}
              />
            </>
          ) : loading ? <p>正在读取条目…</p> : <div className="c-authoring-empty-state"><p>选择一个条目开始编辑。</p></div>}
          {message ? <p className="c-inline-message c-inline-message--error">{message}</p> : null}
        </div>
      </div>
    </section>
  );
}
