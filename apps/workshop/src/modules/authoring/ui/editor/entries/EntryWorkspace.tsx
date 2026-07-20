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
  ConfirmDialog,
  PromptDialog,
} from '../../components/confirm-dialog';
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
import {
  useAutosave,
  useDraftCoordinator,
  useDraftCoordinatorSnapshot,
  useDraftSection,
} from '../../state';
import { useAuthoringFieldIssues } from '../AuthoringIssues';
import { RegexFields, WorldbookFields } from './EntryFields';
import { PortraitImagePicker } from './PortraitImagePicker';
import { localEntryIssues } from '../local-validation';
import {
  entryRegionIdForPointer,
  entryFieldIdForPointer,
  focusEditorElement,
  focusTextPosition,
} from '../navigation';

import './entries.css';

type EntryType = DraftEntryV1['type'];

const TYPE_COPY: Readonly<Record<EntryType, string>> = {
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
};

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

function CopyValueButton({ label, value }: Readonly<{ label: string; value: string }>) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1_600);
    } catch {
      // 剪贴板不可用(非安全上下文等)时保持原样,文本本身可直接选择复制。
    }
  };

  return (
    <button
      type="button"
      className="c-ed-copy"
      aria-label={copied ? '已复制' : label}
      title={copied ? '已复制' : label}
      onClick={() => void copy()}
    >
      {copied ? (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
    </button>
  );
}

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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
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
    setPending('delete');
    try {
      await controller.structural(
        (expectedRevision) => deleteEntry({ draftId: initial.draftId, entryId: initial.entryId, expectedRevision }),
        ['entries'],
      );
      setDeleteOpen(false);
      onDeleted();
    } finally {
      setPending(null);
    }
  }

  async function convert(targetType: 'worldbook' | 'character', displayName?: string) {
    if (pending) return;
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
      setConvertOpen(false);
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
      className="c-entries-editor c-panel"
      aria-labelledby="entry-editor-title"
      onChangeCapture={touchField}
      onInputCapture={touchField}
    >
      <header className="c-entries-editor__head">
        <div className="c-entries-editor__title">
          <Badge variant="outline">{TYPE_COPY[entry.type]}</Badge>
          <h3 id="entry-editor-title">
            {entry.type === 'regex' ? entry.content.scriptName : entry.type === 'character' ? entry.content.displayName : entry.content.comment}
          </h3>
          <p className="c-entries-editor__id">稳定条目身份 <code className="c-mono">{initial.entryId}</code></p>
        </div>
        <div className="c-entries-editor__actions">
          {entry.type === 'worldbook' ? (
            <Button type="button" size="sm" variant="outline" disabled={!editable || pending !== null} onClick={() => setConvertOpen(true)}>转换为角色</Button>
          ) : null}
          {entry.type === 'character' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || pending !== null}
              onClick={() => void convert('worldbook').catch(() => undefined)}
            >
              {pending === 'convert' ? '正在转换…' : '转换为世界书'}
            </Button>
          ) : null}
          {entry.type === 'regex' ? (
            <p className="c-entries-editor__note">Regex 条目不能转换为其他类型。</p>
          ) : null}
          <Button type="button" size="sm" variant="destructive" disabled={!editable || pending !== null} onClick={() => setDeleteOpen(true)}>删除条目</Button>
        </div>
      </header>

      {authoritativeIssues.length > 0 || localIssues.length > 0 ? (
        <div className="c-entries-issues" role="status" aria-live="polite">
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
        <div className="c-entries-character">
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-display-name`}>角色显示名称</FieldLabel>
            <Input id={`${idPrefix}-display-name`} value={entry.content.displayName} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} onChange={(event) => controller.update({ ...entry, content: { ...entry.content, displayName: event.currentTarget.value } })} />
          </Field>
          <section className="c-entries-portraits" aria-labelledby={`entry-${initial.entryId}-portraits`}>
            <h4 id={`entry-${initial.entryId}-portraits`}>角色肖像</h4>
            <Field>
              <FieldLabel id={`${idPrefix}-portrait-label`}>主肖像</FieldLabel>
              <PortraitImagePicker
                id={`${idPrefix}-portrait`}
                labelledBy={`${idPrefix}-portrait-label`}
                ariaLabel="主肖像"
                draftId={initial.draftId}
                assets={assets}
                value={entry.content.portrait}
                disabled={!editable}
                onChange={(portrait) => controller.update({ ...entry, content: { ...entry.content, portrait } })}
              />
              <FieldDescription>只选择当前草稿的逻辑资源；URL 与内容哈希由平台管理。</FieldDescription>
            </Field>
            <div className="c-entries-variants">
              {entry.content.portraitVariants.map((variant, index) => (
                <div key={variant.id} className="c-entries-variant">
                  <PortraitImagePicker
                    id={`${idPrefix}-portrait-variant-${index}-image`}
                    ariaLabel={`肖像变体 ${index + 1} 图片`}
                    draftId={initial.draftId}
                    assets={assets}
                    value={variant.image}
                    disabled={!editable}
                    onChange={(image) => controller.update({
                      ...entry,
                      content: {
                        ...entry.content,
                        portraitVariants: entry.content.portraitVariants.map((candidate) => candidate.id === variant.id ? { ...candidate, image } : candidate),
                      },
                    })}
                  />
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
                  <Button type="button" size="sm" variant="ghost" disabled={!editable || pending !== null} onClick={() => void removeVariant(variant.id).catch(() => undefined)}>删除变体</Button>
                  <details className="c-entries-variant__advanced">
                    <summary>高级信息</summary>
                    <p className="c-entries-variant__id">
                      平台变体 ID：<code className="c-mono">{variant.id}</code>
                      <CopyValueButton label="复制平台变体 ID" value={variant.id} />
                    </p>
                  </details>
                </div>
              ))}
              <div className="c-entries-variant c-entries-variant--new">
                <Input aria-label="新肖像变体名称" value={variantLabel} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable} placeholder="新变体名称" onChange={(event) => setVariantLabel(event.currentTarget.value)} />
                <Button type="button" size="sm" variant="outline" disabled={!editable || !variantLabel || pending !== null} onClick={() => void addVariant().catch(() => undefined)}>{pending === 'variant' ? '正在处理…' : '添加变体'}</Button>
              </div>
            </div>
          </section>
          <section aria-labelledby={`entry-${initial.entryId}-worldbook`}>
            <div className="c-entries-subheading"><h4 id={`entry-${initial.entryId}-worldbook`}>角色世界书字段</h4><p>复用与普通世界书完全相同的字段结构。</p></div>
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

      <details className="c-entries-json">
        <summary>查看只读结构化预览</summary>
        <pre className="c-mono">{JSON.stringify(entry, null, 2)}</pre>
      </details>
      {controller.snapshot.message ? <p role="alert" className="c-entries-alert">{controller.snapshot.message}</p> : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="删除条目？"
        description="删除后当前草稿不再包含此条目；已发布的历史版本不会改变。"
        confirmLabel="删除条目"
        destructive
        busy={pending === 'delete'}
        onConfirm={() => void removeEntry().catch(() => undefined)}
      />
      <PromptDialog
        open={convertOpen}
        onOpenChange={setConvertOpen}
        title="转换为角色"
        description="世界书字段会保留为角色世界书，并需要为角色取一个显示名称。"
        label="角色显示名称"
        maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH}
        initialValue={entry.type === 'worldbook' ? entry.content.comment : ''}
        busy={pending === 'convert'}
        validate={(value) => {
          if (value.length === 0) return '显示名称不能为空。';
          if (value !== value.trim()) return '显示名称首尾不能包含空格。';
          return null;
        }}
        onConfirm={(value) => void convert('character', value).catch(() => undefined)}
      />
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
type OrderGroup = 'worldbook' | 'regex';
type PendingOrder = Readonly<{
  group: OrderGroup;
  regexOrder: readonly string[];
  worldbookOrder: readonly string[];
}>;

interface EntryOrderGroupProps {
  allEntries: readonly EntryListItem[];
  contextId: string;
  disabled: boolean;
  entries: readonly EntryListItem[];
  reordering: boolean;
  selectedEntryId: string | null;
  title: string;
  issueCountFor: (entryId: string) => number;
  onMove: (entryId: string, direction: -1 | 1) => void;
  onReorder: (activeId: string, overId: string) => void;
  onSelect: (entryId: string) => void | Promise<void>;
}

function EntryOrderGroup({
  allEntries,
  contextId,
  disabled,
  entries,
  reordering,
  selectedEntryId,
  title,
  issueCountFor,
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
    <section className="c-entries-order-group" aria-labelledby={titleId}>
      <h3 id={titleId}>{title}</h3>
      <AccessibleSortableList
        contextId={contextId}
        getItemLabel={getEntrySortLabel}
        items={entries.map((entry) => entry.entryId)}
        onReorder={onReorder}
      >
        <ol className="c-entries-list">
          {entries.map((entry) => {
            const typeIndex = allEntries.findIndex((candidate) => candidate.entryId === entry.entryId);
            const issueCount = issueCountFor(entry.entryId);
            return (
              <AccessibleSortableItem
                key={entry.entryId}
                id={entry.entryId}
                className={selectedEntryId === entry.entryId ? 'is-selected' : undefined}
                disabled={disabled || reordering}
              >
                {({ attributes, listeners, setActivatorNodeRef }) => (
                  <>
                    <button type="button" className="c-entries-item" onClick={() => void onSelect(entry.entryId)}>
                      <span className="c-entries-item__meta">
                        <Badge variant="outline" className="c-entries-item__type">{TYPE_COPY[entry.type]}</Badge>
                        {issueCount > 0 ? (
                          <span className="c-entries-item__issues" role="img" aria-label={`${issueCount} 个待处理问题`} />
                        ) : null}
                      </span>
                      <strong className="c-entries-item__label">{entry.label}</strong>
                    </button>
                    <div className="c-entries-item__controls">
                      <Button
                        ref={setActivatorNodeRef}
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="c-entries-item__handle"
                        {...attributes}
                        {...listeners}
                        aria-label={`拖动排序 ${entry.label}`}
                        disabled={disabled || reordering}
                      >↕</Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`上移 ${entry.label}`} disabled={disabled || typeIndex === 0} onClick={() => onMove(entry.entryId, -1)}>↑</Button>
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`下移 ${entry.label}`} disabled={disabled || typeIndex === allEntries.length - 1} onClick={() => onMove(entry.entryId, 1)}>↓</Button>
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
  const coordinatorSnapshot = useDraftCoordinatorSnapshot();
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
  const [creating, setCreating] = useState(false);
  const [orderOverride, setOrderOverride] = useState<Omit<PendingOrder, 'group'> | null>(null);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [reorderingGroup, setReorderingGroup] = useState<OrderGroup | null>(null);
  const entryRequestSequence = useRef(0);
  const orderState = useRef<{
    inFlight: boolean;
    pending: PendingOrder | null;
    timer: number | null;
  }>({ inFlight: false, pending: null, timer: null });
  const serverEntries = listController.snapshot.value;
  // 排序先做本地即时更新(override),防抖后的 PUT 成功重载前,列表按 override 展示。
  const entries = useMemo(() => {
    if (!orderOverride) return serverEntries;
    const rank = new Map<string, number>();
    orderOverride.worldbookOrder.forEach((entryId, index) => rank.set(entryId, index));
    orderOverride.regexOrder.forEach((entryId, index) => {
      rank.set(entryId, orderOverride.worldbookOrder.length + index);
    });
    return [...serverEntries].sort((left, right) => {
      const leftRank = rank.get(left.entryId);
      const rightRank = rank.get(right.entryId);
      if (leftRank === undefined || rightRank === undefined) return 0;
      return leftRank - rightRank;
    });
  }, [serverEntries, orderOverride]);
  const worldbookEntries = entries.filter((entry) => entry.type !== 'regex');
  const regexEntries = entries.filter((entry) => entry.type === 'regex');
  const visibleEntries = entries.filter((entry) => (
    (filter === 'all' || entry.type === filter)
    && entry.label.toLocaleLowerCase('zh-CN').includes(query.toLocaleLowerCase('zh-CN'))
  ));
  const visibleWorldbookEntries = visibleEntries.filter((entry) => entry.type !== 'regex');
  const visibleRegexEntries = visibleEntries.filter((entry) => entry.type === 'regex');
  const filterActive = filter !== 'all' || query !== '';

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
  const selectedDraft = selected
    ? coordinatorSnapshot.sections[`entry:${selected.entryId}`]?.value as DraftEntryV1 | undefined
    : undefined;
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

  useEffect(() => () => {
    if (orderState.current.timer !== null) window.clearTimeout(orderState.current.timer);
  }, []);

  async function flushSelected() {
    if (!selected) return;
    const sectionId = `entry:${selected.entryId}`;
    const snapshot = coordinator.getSnapshot().sections[sectionId];
    if (snapshot && snapshot.generation !== snapshot.savedGeneration) await coordinator.flush(sectionId);
  }

  async function flushDirtyEntrySections() {
    const snapshot = coordinator.getSnapshot();
    for (const [sectionId, section] of Object.entries(snapshot.sections)) {
      if (sectionId.startsWith('entry:') && section.generation !== section.savedGeneration) {
        await coordinator.flush(sectionId);
      }
    }
  }

  function clearPendingOrder() {
    if (orderState.current.timer !== null) window.clearTimeout(orderState.current.timer);
    orderState.current.timer = null;
    orderState.current.pending = null;
    setOrderOverride(null);
  }

  // 800ms 防抖:合并连续拖动/上下移为一次 reorderEntries PUT;
  // 飞行中的新操作只更新排队值,完成后以最新值再发一次。
  async function persistPendingOrder() {
    if (orderState.current.inFlight) return;
    const pending = orderState.current.pending;
    if (!pending) return;
    orderState.current.inFlight = true;
    setReorderingGroup(pending.group);
    try {
      await flushDirtyEntrySections();
      await listController.structural((expectedRevision) => reorderEntries({
        draftId: initialList.draftId,
        expectedRevision,
        worldbookOrder: pending.worldbookOrder,
        regexOrder: pending.regexOrder,
      }));
      if (orderState.current.pending === pending) {
        orderState.current.pending = null;
        setOrderOverride(null);
      }
    } catch (error) {
      // 回滚:列表回退到服务端顺序,并提示本次排序未保存。
      orderState.current.pending = null;
      setOrderOverride(null);
      setReorderError(error instanceof Error ? error.message : '无法调整条目顺序');
    } finally {
      orderState.current.inFlight = false;
      setReorderingGroup(null);
      if (orderState.current.pending) void persistPendingOrder();
    }
  }

  function scheduleOrderPersist(pending: PendingOrder) {
    orderState.current.pending = pending;
    setOrderOverride({ worldbookOrder: pending.worldbookOrder, regexOrder: pending.regexOrder });
    setReorderError(null);
    if (orderState.current.timer !== null) window.clearTimeout(orderState.current.timer);
    orderState.current.timer = window.setTimeout(() => {
      orderState.current.timer = null;
      void persistPendingOrder();
    }, 800);
  }

  async function selectEntry(entryId: string) {
    if (entryId === selected?.entryId) return;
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
      }
    } catch (error) {
      if (requestSequence === entryRequestSequence.current) {
        setMessage(error instanceof Error ? error.message : '无法读取条目');
      }
    } finally {
      if (requestSequence === entryRequestSequence.current) setLoading(false);
    }
  }

  async function addEntry() {
    if (!newLabel || creating) return;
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
      // 列表已由 structural 重载为服务端权威顺序,未发送的本地排序不再适用。
      clearPendingOrder();
      setNewLabel('');
      if (createdId) await selectEntry(createdId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '无法创建条目');
    } finally {
      setCreating(false);
    }
  }

  function moveEntry(entryId: string, direction: -1 | 1) {
    const item = entries.find((entry) => entry.entryId === entryId);
    if (!item) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const order = item.type === 'regex' ? regexOrder : worldbookOrder;
    const next = moveByOffset(order, entryId, direction);
    if (!next) return;
    scheduleOrderPersist({
      group: item.type === 'regex' ? 'regex' : 'worldbook',
      worldbookOrder: item.type === 'regex' ? worldbookOrder : next,
      regexOrder: item.type === 'regex' ? next : regexOrder,
    });
  }

  function moveEntryTo(activeId: string, overId: string) {
    const activeEntry = entries.find((entry) => entry.entryId === activeId);
    const overEntry = entries.find((entry) => entry.entryId === overId);
    if (!activeEntry || !overEntry || (activeEntry.type === 'regex') !== (overEntry.type === 'regex')) return;
    const worldbookOrder = worldbookEntries.map((entry) => entry.entryId);
    const regexOrder = regexEntries.map((entry) => entry.entryId);
    const next = reorderByIdentity(activeEntry.type === 'regex' ? regexOrder : worldbookOrder, activeId, overId);
    if (!next) return;
    scheduleOrderPersist({
      group: activeEntry.type === 'regex' ? 'regex' : 'worldbook',
      worldbookOrder: activeEntry.type === 'regex' ? worldbookOrder : next,
      regexOrder: activeEntry.type === 'regex' ? next : regexOrder,
    });
  }

  async function closeSelected() {
    setMessage(null);
    try {
      await flushSelected();
      entryRequestSequence.current += 1;
      setSelected(null);
      replaceEntryUrlParam(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存完成前无法返回列表');
    }
  }

  function handleDeleted() {
    // 删除后列表由服务端重载,未发送的本地排序(仍含被删条目)必须作废。
    clearPendingOrder();
    entryRequestSequence.current += 1;
    setSelected(null);
    replaceEntryUrlParam(null);
  }

  const selectedLabel = selected
    ? entries.find((entry) => entry.entryId === selected.entryId)?.label ?? null
    : null;

  return (
    <section className="c-entries" aria-labelledby="entries-title">
      <header className="c-entries-head">
        <div className="c-entries-head__copy">
          <h2 id="entries-title">内容条目</h2>
          <p>管理世界书、角色与正则条目，拖拽调整顺序。</p>
        </div>
        <Badge variant="outline">{entries.length}</Badge>
      </header>
      <div className={`c-entries-layout${selected ? ' has-selection' : ''}`}>
        <aside id="entry-browser" className="c-entries-browser c-panel" tabIndex={-1}>
          <div className="c-entries-browser__create">
            <NativeSelect aria-label="新条目类型" value={newType} disabled={!editable || creating} onChange={(event) => setNewType(event.currentTarget.value as EntryType)}>
              <NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
            </NativeSelect>
            <Input aria-label="新条目名称" value={newLabel} maxLength={WORKSHOP_DISPLAY_LABEL_MAX_LENGTH} disabled={!editable || creating} placeholder="新条目名称" onChange={(event) => setNewLabel(event.currentTarget.value)} />
            <Button type="button" size="sm" disabled={!editable || !newLabel || creating} onClick={() => void addEntry()}>{creating ? '正在创建…' : '新建'}</Button>
          </div>
          <div className="c-entries-browser__filters">
            <Input value={query} placeholder="搜索条目" aria-label="搜索条目" onChange={(event) => setQuery(event.currentTarget.value)} />
            <NativeSelect value={filter} aria-label="条目类型筛选" onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}>
              <NativeSelectOption value="all">全部类型</NativeSelectOption><NativeSelectOption value="worldbook">世界书</NativeSelectOption><NativeSelectOption value="character">角色</NativeSelectOption><NativeSelectOption value="regex">Regex</NativeSelectOption>
            </NativeSelect>
          </div>
          <div id="entry-order-list" tabIndex={-1}>
            {visibleEntries.length === 0 ? <p className="c-entries-browser__empty">没有匹配的条目。</p> : (
              <>
                {filterActive ? (
                  <p className="c-entries-hint">筛选状态下排序作用于完整列表</p>
                ) : null}
                <div className="c-entries-order-groups">
                  {visibleWorldbookEntries.length > 0 ? (
                    <EntryOrderGroup
                      allEntries={worldbookEntries}
                      contextId="worldbook-entry-order-sortable"
                      disabled={!editable}
                      reordering={reorderingGroup === 'worldbook'}
                      entries={visibleWorldbookEntries}
                      selectedEntryId={selected?.entryId ?? null}
                      title="世界书与角色顺序"
                      issueCountFor={issueCountFor}
                      onMove={moveEntry}
                      onReorder={moveEntryTo}
                      onSelect={selectEntry}
                    />
                  ) : null}
                  {visibleRegexEntries.length > 0 ? (
                    <EntryOrderGroup
                      allEntries={regexEntries}
                      contextId="regex-entry-order-sortable"
                      disabled={!editable}
                      reordering={reorderingGroup === 'regex'}
                      entries={visibleRegexEntries}
                      selectedEntryId={selected?.entryId ?? null}
                      title="Regex 顺序"
                      issueCountFor={issueCountFor}
                      onMove={moveEntry}
                      onReorder={moveEntryTo}
                      onSelect={selectEntry}
                    />
                  ) : null}
                </div>
              </>
            )}
            {reorderError ? <p role="alert" className="c-entries-alert">{reorderError}</p> : null}
          </div>
        </aside>
        <div className="c-entries-detail">
          {selected ? (
            <>
              <div className="c-entries-detail__bar">
                <Button type="button" size="sm" variant="ghost" className="c-entries-detail__back" onClick={() => void closeSelected()}>← 返回条目列表</Button>
                {selectedLabel ? <span className="c-entries-detail__name c-truncate">{selectedLabel}</span> : null}
              </div>
              <EntryEditor
                key={selected.entryId}
                assets={assets}
                editable={editable}
                focusPointer={navigation?.focusPointer ?? null}
                initial={selected}
                onDeleted={handleDeleted}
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
          {message ? <p role="alert" className="c-entries-alert">{message}</p> : null}
        </div>
      </div>
    </section>
  );
}
