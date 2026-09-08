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
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewInteractionEntryContentDetailV1,
  LocalPreviewInteractionNodeV1,
  LocalPreviewInteractionPackageContentActionV1,
  LocalPreviewInteractionSwitchActionV1,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import {
  LocalPreviewEntryCard,
} from './LocalPreviewEntryCard';
import {
  LocalPreviewEntryContentDiff,
  type LocalPreviewEntryContentDetailRequestV1,
} from './LocalPreviewEntryContentDiff';
import {
  LocalPreviewPackageIntentActions,
  type LocalPreviewPackageIntent,
} from './LocalPreviewPackageIntentActions';
import { entryTitle } from './local-preview-entry';
import { resolveLocalPreviewEntryPageSize } from './local-preview-inspector-pagination';
import styles from './local-preview-inspector.module.css';

export interface LocalPreviewNodeInspectorProps {
  node: LocalPreviewInteractionNodeV1 | null;
  componentRole?: LocalPreviewGraphNodeViewModelV1['componentRole'];
  availableUpdateVersion?: string | null;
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
    intent: LocalPreviewPackageIntent,
  ): Promise<boolean>;
}

const ENTRY_PAGE_SIZE = 6;

function runtimeStatusLabel(
  status: LocalPreviewInteractionNodeV1['runtimeStatus']['next'],
): string {
  if (status === 'enabled') return '全部启用';
  if (status === 'mixed') return '部分启用';
  if (status === 'disabled') return '全部停用';
  return '待确认';
}

function missingCurrentVersionLabel(
  node: LocalPreviewInteractionNodeV1,
  componentRole: LocalPreviewGraphNodeViewModelV1['componentRole'],
): string {
  if (node.kind === 'package') return '尚未安装';
  return componentRole === 'role-pool' ? '尚未切换' : '尚未激活';
}

type EntryPageState = Readonly<{
  nodeId: string;
  page: number;
}>;

/** 展开的内容差异面板选择:与节点绑定,切换节点后自动失效。 */
type DetailSelection = Readonly<{
  nodeId: string;
  entryId: string;
}>;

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
 * `frozen` 为真时跳过全部测量(内容差异面板展开期,高度反馈会把展开的
 * 条目挤出当前页);解冻后立即重测一次。
 */
function useEntryPageSize(
  totalEntries: number,
  frozen: boolean,
): Readonly<{
  sectionRef: RefObject<HTMLElement | null>;
  entriesRef: RefObject<HTMLDivElement | null>;
  pageSize: number;
}> {
  const sectionRef = useRef<HTMLElement | null>(null);
  const entriesRef = useRef<HTMLDivElement | null>(null);
  const pageSizeRef = useRef(ENTRY_PAGE_SIZE);
  const [pageSize, setPageSize] = useState(ENTRY_PAGE_SIZE);
  const appliedPadRef = useRef(0);
  const frozenRef = useRef(frozen);
  const applyRef = useRef<() => void>(() => {});

  useIsomorphicLayoutEffect(() => {
    frozenRef.current = frozen;
  }, [frozen]);

  useIsomorphicLayoutEffect(() => {
    if (!frozen) applyRef.current();
  }, [frozen]);

  useIsomorphicLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const section = sectionRef.current;
    const column = section?.parentElement;
    if (!section || !column) return undefined;

    const reset = () => {
      pageSizeRef.current = ENTRY_PAGE_SIZE;
      setPageSize(ENTRY_PAGE_SIZE);
      section.style.removeProperty('--node-inspector-pad-bottom');
      appliedPadRef.current = 0;
    };

    const apply = () => {
      if (frozenRef.current) return;
      const columnHeight = column.clientHeight;
      if (columnHeight <= 0) return;
      // 仅固定高度、无滚动列(桌面右列 overflow:hidden)做分页自适应;
      // 文档流/滚动容器(移动端、dock)回到基准页大小与自然高度。
      if (getComputedStyle(column).overflowY !== 'hidden') {
        reset();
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
    applyRef.current = apply;

    let measurementFrame: number | null = null;
    const scheduleApply = () => {
      if (frozenRef.current || measurementFrame !== null) return;
      measurementFrame = window.requestAnimationFrame(() => {
        measurementFrame = null;
        apply();
      });
    };

    // 条目总数变化(切节点):回到基准页大小,再由测量上调;
    // 冻结期(差异面板展开)保持当前页大小,解冻后由重测接管。
    if (!frozenRef.current) reset();
    apply();
    const observer = new ResizeObserver(scheduleApply);
    observer.observe(section);
    observer.observe(column);
    return () => {
      if (measurementFrame !== null) {
        window.cancelAnimationFrame(measurementFrame);
      }
      observer.disconnect();
    };
  }, [totalEntries]);

  return { sectionRef, entriesRef, pageSize };
}

export function LocalPreviewNodeInspector({
  node,
  componentRole = node?.kind === 'component' ? 'ordinary' : null,
  availableUpdateVersion = null,
  checking = false,
  applySwitchAction,
  applyPackageContentAction,
  loadEntryContentDetail,
  setPackageIntent,
}: LocalPreviewNodeInspectorProps) {
  const headingId = useId();
  const [pendingOperation, setPendingOperation] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [detailSelection, setDetailSelection] = useState<DetailSelection | null>(null);
  const [entryPageState, setEntryPageState] = useState<EntryPageState>({
    nodeId: '',
    page: 0,
  });
  const inspectorNodeId = node?.nodeId ?? null;
  const activeDetailEntryId = detailSelection !== null
    && detailSelection.nodeId === inspectorNodeId
    ? detailSelection.entryId
    : null;
  const selectedDetailEntry = node !== null && activeDetailEntryId !== null
    ? node.entries.find(({ entryId }) => entryId === activeDetailEntryId) ?? null
    : null;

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
  // 仅当条目仍存在且可构造详情请求时视为展开,避免刷新后残留
  // 「展开中」的冻结/滚动状态却没有可见面板。
  const detailOpen = selectedDetailEntry !== null && detailRequest !== null;

  const { sectionRef, entriesRef, pageSize } = useEntryPageSize(
    node?.entries.length ?? 0,
    detailOpen,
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
      if (applied) setDetailSelection(null);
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
  const componentMembershipActionAvailable = node.kind === 'component'
    && node.canChangeMembership;
  const nodeSwitchAvailable = !componentMembershipActionAvailable
    && node.editable
    && node.runtimeStatus.next !== null
    && node.runtimeStatus.next !== 'unknown';
  const nextRuntimeActive = node.runtimeStatus.next === 'enabled'
    || node.runtimeStatus.next === 'mixed';
  const statusMessage = pendingOperation !== null
    ? '正在应用调整…'
    : checking
      ? '正在更新预览…'
      : message;

  return (
    <section
      aria-labelledby={headingId}
      className={styles.nodeInspector}
      data-detail-open={detailOpen || undefined}
      ref={sectionRef}
    >
      <WorkshopSectionHead
        className={styles.nodeInspector__head}
        actions={
          <>
            {componentMembershipActionAvailable ? (
              <Button
                aria-label={`${node.membership.next ? '停用' : '激活'} ${node.title}`}
                disabled={mutationDisabled}
                onClick={() => {
                  const selected = !node.membership.next;
                  void runMutation(
                    `component-selection:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'set-owner-activation',
                      target: { kind: 'component', id: node.ownerId },
                      enabled: selected,
                    }),
                    selected ? '已激活组件。' : '已停用组件。',
                  );
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                {node.membership.next ? '停用组件' : '激活组件'}
              </Button>
            ) : nodeSwitchAvailable ? (
              <Button
                aria-checked={nextRuntimeActive}
                aria-label={`${node.title}开关`}
                disabled={mutationDisabled}
                onClick={() => {
                  const checked = node.runtimeStatus.next === 'disabled';
                  void runMutation(
                    `node-switch:${node.nodeId}`,
                    () => applySwitchAction({
                      kind: 'set-owner-activation',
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
                {runtimeStatusLabel(node.runtimeStatus.next)}
              </Button>
            ) : (
              <Badge variant="outline">
                {runtimeStatusLabel(node.runtimeStatus.next)}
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
                <LocalPreviewPackageIntentActions
                  availableUpdateVersion={availableUpdateVersion}
                  disabled={mutationDisabled}
                  node={node}
                  runMutation={runMutation}
                  setPackageIntent={setPackageIntent}
                />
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
              <span className={styles.nodeInspector__notCurrent}>
                {missingCurrentVersionLabel(node, componentRole)}
              </span>
            ) : (
              <Badge className="c-mono" variant="outline">
                v{installedVersion}
              </Badge>
            )}
          </>
        }
      />

      {node.notice ? (
        <p className={styles.nodeInspector__notice}>
          {node.notice}
        </p>
      ) : null}

      <div className={styles.nodeInspector__entries} ref={entriesRef}>
        {visibleEntries.map((entry) => {
          const detailOpenForEntry = activeDetailEntryId === entry.entryId
            && detailRequest !== null;
          return (
            <LocalPreviewEntryCard
              detailOpen={detailOpenForEntry}
              detailPanel={detailOpenForEntry && detailRequest ? (
                <LocalPreviewEntryContentDiff
                  loadDetail={loadEntryContentDetail}
                  onClose={() => setDetailSelection(null)}
                  request={detailRequest}
                  title={entryTitle(entry)}
                />
              ) : null}
              entry={entry}
              key={entry.entryId}
              mutationDisabled={mutationDisabled}
              onRestoreOriginal={() => {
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
              onResetSwitchDefault={() => {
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
              onSwitchToggle={(checked) => {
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
              onToggleDetail={() => setDetailSelection(activeDetailEntryId === entry.entryId
                ? null
                : { nodeId: node.nodeId, entryId: entry.entryId })}
              ownerKind={node.kind}
            />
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
              setDetailSelection(null);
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
              setDetailSelection(null);
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            下一页
          </Button>
        </nav>
      ) : null}
    </section>
  );
}
