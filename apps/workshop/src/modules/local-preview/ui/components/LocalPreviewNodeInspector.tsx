'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { RotateCcw } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';

import type {
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionEntryV1,
  LocalPreviewInteractionNodeV1,
  LocalPreviewInteractionPackageContentActionV1,
  LocalPreviewInteractionSwitchActionV1,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import {
  LocalPreviewEntryContentDiff,
  type LocalPreviewEntryContentDetailRequestV1,
} from './LocalPreviewEntryContentDiff';
import {
  LocalPreviewStatusPoint,
  type LocalPreviewStatusPointTone,
} from './LocalPreviewStatusPoint';
import { resolveLocalPreviewEntryPageSize } from './local-preview-inspector-pagination';
import styles from './local-preview-inspector.module.css';

export interface LocalPreviewNodeInspectorProps {
  node: LocalPreviewInteractionNodeV1 | null;
  checking?: boolean;
  applySwitchAction(
    action: LocalPreviewInteractionSwitchActionV1,
  ): Promise<boolean>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<boolean>;
  loadEntryContentDetail(
    request: LocalPreviewEntryContentDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionEntryContentDetailV1>;
  setPackageIntent(
    packageId: string,
    intent:
      | Readonly<{ operation: 'add-unlocked' }>
      | Readonly<{ operation: 'pin'; version: string }>
      | Readonly<{ operation: 'remove' | 'clear' }>,
  ): Promise<boolean>;
}

const entryKindLabels = Object.freeze({
  worldbook: '世界书',
  character: '角色',
  regex: 'Regex',
  unknown: '未知条目',
});

const ENTRY_PAGE_SIZE = 6;

type EntryPageState = Readonly<{
  nodeId: string;
  page: number;
}>;

type EntryFact = Readonly<{
  label: string;
  value: string;
  summary?: true;
}>;

function enabledLabel(value: boolean | null): string {
  if (value === true) return '已启用';
  if (value === false) return '已停用';
  return '待确认';
}

function enabledTone(value: boolean | null): LocalPreviewStatusPointTone {
  if (value === true) return 'positive';
  if (value === false) return 'negative';
  return 'neutral';
}

function contentStatusLabel(
  status: LocalPreviewInteractionEntryV1['content']['nextStatus'],
): string {
  if (status === 'exact') return '与原版一致';
  if (status === 'alternative') return '当前使用另一实现';
  if (status === 'modified') return '本地内容已修改';
  if (status === 'unverified-withdrawn') return '已撤回，无法确认内容';
  if (status === 'pending-verification') return '内容检查中';
  if (status === 'not-applicable') return '内容状态可用';
  return '内容无法确认';
}

function entryTitle(entry: LocalPreviewInteractionEntryV1): string {
  const kindSeparator = `.${entry.kind}.`;
  const kindIndex = entry.entryId.indexOf(kindSeparator);
  if (kindIndex < 0) return entry.entryId;
  const title = entry.entryId.slice(kindIndex + kindSeparator.length);
  return title.length > 0 ? title : entry.entryId;
}

function entryFacts(entry: LocalPreviewInteractionEntryV1): readonly EntryFact[] {
  const facts: EntryFact[] = [];
  const installed = entry.enabled.installed;
  const next = entry.enabled.next;
  const originalDefault = entry.enabled.default;

  if (installed !== next) {
    facts.push({
      label: '开关',
      value: `${enabledLabel(installed)} → ${enabledLabel(next)}`,
    });
  }
  if (
    originalDefault !== null
    && originalDefault !== next
    && (installed === next || originalDefault !== installed)
  ) {
    facts.push({
      label: '原版默认',
      value: enabledLabel(originalDefault),
    });
  }
  if (entry.content.installedStatus !== entry.content.nextStatus) {
    facts.push({
      label: '内容',
      value: `${contentStatusLabel(entry.content.installedStatus)} → ${
        contentStatusLabel(entry.content.nextStatus)
      }`,
    });
  } else if (entry.content.nextStatus !== 'exact') {
    facts.push({
      label: '内容',
      value: contentStatusLabel(entry.content.nextStatus),
    });
  }

  if (facts.length > 0) return facts;
  return [{
    label: '状态',
    value: originalDefault !== null && originalDefault === next
      ? '与原版一致'
      : '内容与原版一致',
    summary: true,
  }];
}

function nodeKindLabel(node: LocalPreviewInteractionNodeV1): string {
  if (node.kind === 'component') return '组件';
  return node.packageType === 'dlc' ? 'DLC' : 'MOD';
}

/** SSR 下退化为 useEffect(服务端不执行),客户端保持绘制前测量。 */
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** 列底保底留白:填充后至少保留的呼吸空间。 */
const NODE_INSPECTOR_RESERVE_PX = 16;

/**
 * 右列分页自适应:按可用列高上调每页词条卡数(空白过大就增加卡数,
 * 卡片与行距保持自然高度),词条总数已尽时余量留作列底 padding;
 * 视口变矮导致内容超高时收回页大小(带迟滞,避免与上调分支振荡)。
 * 仅当父列是固定高度容器(slack > 0)时上调;文档流/滚动容器
 * (slack ≤ 0)保持基准页大小与自然高度。条目总数变化时回到基准页
 * 大小再重新上调;无 ResizeObserver 环境(jsdom)时静默跳过。
 * 只有完整页可作为上调容量的测量样本;末页余量只补留白,避免容量变化
 * 反过来改变末页余数并形成反馈振荡。
 */
function useEntryPageSize(totalEntries: number): Readonly<{
  sectionRef: RefObject<HTMLElement | null>;
  entriesRef: RefObject<HTMLDivElement | null>;
  pageSize: number;
}> {
  const sectionRef = useRef<HTMLElement | null>(null);
  const entriesRef = useRef<HTMLDivElement | null>(null);
  const pageSizeRef = useRef(ENTRY_PAGE_SIZE);
  const [pageSize, setPageSize] = useState(ENTRY_PAGE_SIZE);
  const appliedPadRef = useRef(0);

  useIsomorphicLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const section = sectionRef.current;
    const column = section?.parentElement;
    if (!section || !column) return undefined;

    // 条目总数变化(切节点):回到基准页大小,再由测量上调。
    pageSizeRef.current = ENTRY_PAGE_SIZE;
    setPageSize(ENTRY_PAGE_SIZE);
    section.style.removeProperty('--node-inspector-pad-bottom');
    appliedPadRef.current = 0;

    const apply = () => {
      const columnHeight = column.clientHeight;
      if (columnHeight <= 0) return;
      // 仅固定高度、无滚动列(桌面右列 overflow:hidden)做分页自适应;
      // 文档流/滚动容器(移动端、dock)回到基准页大小与自然高度。
      if (getComputedStyle(column).overflowY !== 'hidden') {
        section.style.removeProperty('--node-inspector-pad-bottom');
        appliedPadRef.current = 0;
        if (pageSizeRef.current !== ENTRY_PAGE_SIZE) {
          pageSizeRef.current = ENTRY_PAGE_SIZE;
          setPageSize(ENTRY_PAGE_SIZE);
        }
        return;
      }
      const natural = section.scrollHeight - appliedPadRef.current;
      const slack = columnHeight - natural - NODE_INSPECTOR_RESERVE_PX;
      const entries = entriesRef.current;
      const visible = entries?.children.length ?? 0;
      const avgSlot = visible > 0 ? (entries?.scrollHeight ?? 0) / visible : 0;
      let capacityDelta = 0;
      if (avgSlot > 0 && slack > 0) {
        capacityDelta = Math.floor(slack / avgSlot);
      } else if (avgSlot > 0 && slack < -NODE_INSPECTOR_RESERVE_PX) {
        // 视口变矮后内容超高会被列裁剪且无恢复途径,收回页大小。
        capacityDelta = -Math.ceil(-slack / avgSlot);
      }
      const next = resolveLocalPreviewEntryPageSize({
        currentPageSize: pageSizeRef.current,
        visibleEntryCount: visible,
        totalEntryCount: totalEntries,
        capacityDelta,
      });
      if (next !== pageSizeRef.current) {
        pageSizeRef.current = next;
        setPageSize(next);
        return;
      }
      const pad = Math.max(0, slack);
      if (Math.abs(pad - appliedPadRef.current) < 1) return;
      appliedPadRef.current = pad;
      section.style.setProperty('--node-inspector-pad-bottom', `${pad}px`);
    };

    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(section);
    observer.observe(column);
    return () => observer.disconnect();
  }, [totalEntries]);

  return { sectionRef, entriesRef, pageSize };
}

export function LocalPreviewNodeInspector({
  node,
  checking = false,
  applySwitchAction,
  applyPackageContentAction,
  loadEntryContentDetail,
  setPackageIntent,
}: LocalPreviewNodeInspectorProps) {
  const headingId = useId();
  const [pendingOperation, setPendingOperation] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedDetailEntryId, setSelectedDetailEntryId] = useState<string | null>(null);
  const [entryPageState, setEntryPageState] = useState<EntryPageState>({
    nodeId: '',
    page: 0,
  });
  const selectedDetailEntry = node?.entries.find(({ entryId }) => (
    entryId === selectedDetailEntryId
  )) ?? null;
  const detailRequest = useMemo<LocalPreviewEntryContentDetailRequestV1 | null>(() => {
    if (
      node?.kind !== 'package'
      || node.versions.installed === null
      || selectedDetailEntry === null
    ) {
      return null;
    }
    return {
      packageId: node.ownerId,
      version: node.versions.installed,
      entryId: selectedDetailEntry.entryId,
    };
  }, [node, selectedDetailEntry]);

  const { sectionRef, entriesRef, pageSize } = useEntryPageSize(
    node?.entries.length ?? 0,
  );
  const entryPageCount = Math.max(
    1,
    Math.ceil((node?.entries.length ?? 0) / pageSize),
  );
  const requestedEntryPage = node !== null && entryPageState.nodeId === node.nodeId
    ? entryPageState.page
    : 0;
  const entryPage = Math.min(requestedEntryPage, entryPageCount - 1);
  const visibleEntries = node === null
    ? []
    : node.entries.slice(
        entryPage * pageSize,
        (entryPage + 1) * pageSize,
      );

  async function runMutation(
    operationId: string,
    operation: () => Promise<boolean>,
    successMessage: string,
  ): Promise<void> {
    if (pendingOperation !== null || checking) return;
    setPendingOperation(operationId);
    setMessage(null);
    try {
      const applied = await operation();
      if (applied) setSelectedDetailEntryId(null);
      setMessage(applied
        ? successMessage
        : '调整没有生效，请重试。');
    } catch {
      setMessage('调整没有生效，请重试。');
    } finally {
      setPendingOperation(null);
    }
  }

  if (node === null) {
    return (
      <section className={`${styles.nodeInspector} ${styles.nodeInspector__empty}`}>
        <h3>选择图中的内容查看详情</h3>
      </section>
    );
  }

  const mutationDisabled = checking || pendingOperation !== null;
  const installedVersion = node.versions.installed;
  const installedPackageVersion = node.kind === 'package'
    ? node.versions.installed
    : null;
  const nextPackageVersion = node.kind === 'package'
    ? node.versions.next
    : null;
  const nodeSwitchAvailable = node.editable
    && node.enabled.next !== null
    && !(node.required && node.enabled.next === true);
  const statusMessage = pendingOperation !== null
    ? '正在应用调整…'
    : checking
      ? '正在更新预览…'
      : message;

  return (
    <section
      aria-labelledby={headingId}
      className={styles.nodeInspector}
      ref={sectionRef}
    >
      <WorkshopSectionHead
        actions={
          <>
            {nodeSwitchAvailable ? (
              <Button
                aria-checked={node.enabled.next === true}
                aria-label={`${node.title}开关`}
                disabled={mutationDisabled}
                onClick={() => {
                  const checked = node.enabled.next !== true;
                  void runMutation(
                    `node-switch:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'set-node-enabled',
                      target: { kind: node.kind, id: node.ownerId },
                      enabled: checked,
                    }),
                    checked ? '已启用。' : '已停用。',
                  );
                }}
                role="switch"
                size="sm"
                type="button"
                variant="outline"
              >
                {enabledLabel(node.enabled.next)}
              </Button>
            ) : (
              <Badge variant="outline">
                {node.required ? '始终启用' : enabledLabel(node.enabled.next)}
              </Badge>
            )}
            {node.canResetSwitchDefaults ? (
              <Button
                aria-label={`恢复${node.title}默认开关`}
                disabled={mutationDisabled}
                onClick={() => {
                  void runMutation(
                    `reset-node:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'reset-node-switch-defaults',
                      target: { kind: node.kind, id: node.ownerId },
                    }),
                    '已恢复默认开关。',
                  );
                }}
                size="icon-xs"
                title="恢复默认开关"
                type="button"
                variant="ghost"
              >
                <RotateCcw />
              </Button>
            ) : null}
            {node.kind === 'package' ? (
              <>
                {node.membership.next
                  && nextPackageVersion !== null
                  && (node.hardPinned || node.canPinVersion) ? (
                  <Button
                    disabled={mutationDisabled}
                    onClick={() => {
                      void runMutation(
                        `pin-node:${node.nodeId}`,
                        () => setPackageIntent(
                          node.ownerId,
                          node.hardPinned
                            ? { operation: 'add-unlocked' }
                            : { operation: 'pin', version: nextPackageVersion },
                        ),
                        node.hardPinned
                          ? '已改为自动选择版本。'
                          : `已锁定 v${nextPackageVersion}。`,
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {node.hardPinned
                      ? '取消版本锁定'
                      : `锁定 v${nextPackageVersion}`}
                  </Button>
                ) : null}
                {node.canChangeMembership ? (
                  <Button
                    disabled={mutationDisabled}
                    onClick={() => {
                      const restoring = node.hardExcluded;
                      const cancellingAddition = !node.membership.installed;
                      void runMutation(
                        `membership-node:${node.nodeId}`,
                        () => setPackageIntent(node.ownerId, {
                          operation: restoring || cancellingAddition
                            ? 'clear'
                            : 'remove',
                        }),
                        restoring
                          ? '已保留当前安装。'
                          : cancellingAddition
                            ? '已取消加入。'
                            : '已准备移除该扩展。',
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {node.hardExcluded
                      ? '保留已安装版本'
                      : node.membership.installed
                        ? '准备移除'
                        : '取消准备安装'}
                  </Button>
                ) : null}
                {node.canRestoreAllOriginal ? (
                  <Button
                    disabled={mutationDisabled}
                    onClick={() => {
                      void runMutation(
                        `restore-node:${node.nodeId}`,
                        () => installedPackageVersion === null
                          ? Promise.resolve(false)
                          : applyPackageContentAction(
                              node.ownerId,
                              installedPackageVersion,
                              { kind: 'restore-package-original' },
                            ),
                        '已还原全部内容。',
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    全部还原
                  </Button>
                ) : null}
              </>
            ) : null}
          </>
        }
        headingId={headingId}
        meta={
          <div className={styles.nodeInspector__messageSlot} aria-live="polite">
            {statusMessage ? (
              <p className={styles.nodeInspector__message} role="status">
                {statusMessage}
              </p>
            ) : null}
          </div>
        }
        title={node.title}
        titleExtras={
          <>
            <Badge variant={node.kind === 'component' ? 'secondary' : 'outline'}>
              {nodeKindLabel(node)}
            </Badge>
            {installedVersion === null ? (
              <span className={styles.nodeInspector__uninstalled}>尚未安装</span>
            ) : (
              <Badge className="c-mono" variant="outline">
                v{installedVersion}
              </Badge>
            )}
          </>
        }
      />

      <div className={styles.nodeInspector__entries} ref={entriesRef}>
        {visibleEntries.map((entry) => {
          const entryMutationDisabled = mutationDisabled
            || !entry.editable
            || entry.enabled.next === null;
          const title = entryTitle(entry);
          const facts = entryFacts(entry);
          const unchanged = facts.length === 1 && facts[0]?.summary === true;
          return (
            <article
              className={styles.nodeInspectorEntry}
              data-enabled={entry.enabled.next === null
                ? 'unknown'
                : entry.enabled.next ? 'true' : 'false'}
              data-state={unchanged ? 'unchanged' : 'changed'}
              key={entry.entryId}
            >
              <div className={styles.nodeInspectorEntry__head}>
                <div className={styles.nodeInspectorEntry__identity}>
                  <Badge className={styles.nodeInspectorEntry__kind} variant="outline">
                    {entryKindLabels[entry.kind]}
                  </Badge>
                  <h4 title={entry.entryId}>{title}</h4>
                </div>
                <div className={styles.nodeInspectorEntry__headActions}>
                  {entry.editable && entry.enabled.next !== null ? (
                    <Button
                      aria-checked={entry.enabled.next === true}
                      aria-label={`${title}开关`}
                      className={styles.nodeInspectorEntry__switch}
                      disabled={entryMutationDisabled}
                      onClick={() => {
                        const checked = entry.enabled.next !== true;
                        void runMutation(
                          `entry-switch:${node.nodeId}:${entry.entryId}`,
                          () => applySwitchAction({
                            kind: 'set-entry-enabled',
                            owner: { kind: node.kind, id: node.ownerId },
                            entryId: entry.entryId,
                            enabled: checked,
                          }),
                          checked ? '已启用条目。' : '已停用条目。',
                        );
                      }}
                      role="switch"
                      size="xs"
                      type="button"
                      variant="outline"
                    >
                      <LocalPreviewStatusPoint
                        className={styles.nodeInspectorEntry__statePoint}
                        decorative
                        label={enabledLabel(entry.enabled.next)}
                        tone={enabledTone(entry.enabled.next)}
                      />
                      {enabledLabel(entry.enabled.next)}
                    </Button>
                  ) : (
                    <Badge
                      className={`${styles.nodeInspector__switchStatus} ${styles.nodeInspectorEntry__switchStatus}`}
                      variant="outline"
                    >
                      <LocalPreviewStatusPoint
                        className={styles.nodeInspectorEntry__statePoint}
                        decorative
                        label={enabledLabel(entry.enabled.next)}
                        tone={enabledTone(entry.enabled.next)}
                      />
                      {enabledLabel(entry.enabled.next)}
                    </Badge>
                  )}
                  {entry.canResetSwitchDefault ? (
                    <Button
                      aria-label={`恢复${title}默认开关`}
                      disabled={mutationDisabled}
                      onClick={() => {
                        void runMutation(
                          `reset-entry:${node.nodeId}:${entry.entryId}`,
                          () => applySwitchAction({
                            kind: 'reset-entry-switch-default',
                            owner: { kind: node.kind, id: node.ownerId },
                            entryId: entry.entryId,
                          }),
                          '已恢复默认开关。',
                        );
                      }}
                      size="xs"
                      type="button"
                      variant="outline"
                    >
                      恢复默认
                    </Button>
                  ) : null}
                </div>
              </div>

              <dl className={styles.nodeInspectorEntry__facts}>
                {facts.map((fact) => (
                  <div key={fact.label}>
                    <dt className={fact.summary ? 'sr-only' : undefined}>{fact.label}</dt>
                    <dd className={fact.summary ? styles.nodeInspectorEntry__summary : undefined}>
                      {fact.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className={styles.nodeInspectorEntry__actions}>
                {node.kind === 'package' && entry.content.canRestoreOriginal ? (
                  <Button
                    disabled={mutationDisabled}
                    onClick={() => {
                      void runMutation(
                        `restore-entry:${node.nodeId}:${entry.entryId}`,
                        () => installedPackageVersion === null
                          ? Promise.resolve(false)
                          : applyPackageContentAction(
                              node.ownerId,
                              installedPackageVersion,
                              {
                                kind: 'restore-entry-original',
                                entryId: entry.entryId,
                              },
                            ),
                        '已还原内容。',
                      );
                    }}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    还原原版
                  </Button>
                ) : null}
                {entry.content.detailAvailable ? (
                  <Button
                    aria-expanded={selectedDetailEntry?.entryId === entry.entryId}
                    onClick={() => setSelectedDetailEntryId((current) => (
                      current === entry.entryId ? null : entry.entryId
                    ))}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    查看内容变化
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {entryPageCount > 1 ? (
        <nav aria-label={`${node.title}条目分页`} className={styles.nodeInspector__pagination}>
          <Button
            disabled={entryPage === 0}
            onClick={() => {
              setEntryPageState({
                nodeId: node.nodeId,
                page: entryPage - 1,
              });
              setSelectedDetailEntryId(null);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            上一页
          </Button>
          <span className={styles.nodeInspector__paginationMeta} aria-live="polite">
            <strong>{entryPage + 1}</strong> / {entryPageCount} 页 · 共 {node.entries.length} 项
          </span>
          <Button
            disabled={entryPage === entryPageCount - 1}
            onClick={() => {
              setEntryPageState({
                nodeId: node.nodeId,
                page: entryPage + 1,
              });
              setSelectedDetailEntryId(null);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            下一页
          </Button>
        </nav>
      ) : null}

      {detailRequest ? (
        <LocalPreviewEntryContentDiff
          loadDetail={loadEntryContentDetail}
          onClose={() => setSelectedDetailEntryId(null)}
          request={detailRequest}
        />
      ) : null}
    </section>
  );
}
