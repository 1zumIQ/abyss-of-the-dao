'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  useId,
  useState,
  type ChangeEvent,
} from 'react';

import {
  LocalPreviewDiagnosticOverlay,
  LocalPreviewGraph,
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';
import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import styles from './local-preview-workspace.module.css';

type PreviewState = WorkshopPreviewContextValue['state'];

const EMPTY_DIFF = Object.freeze({
  groups: Object.freeze([]),
  summary: Object.freeze({
    hasChanges: false,
    changedNodes: 0,
    changedEntries: 0,
    unchangedNodes: 0,
    accessibleText: '当前没有准备中的调整',
  }),
}) satisfies LocalPreviewUnifiedDiffViewModelV1;

function sessionStatus(state: PreviewState): Readonly<{
  label: string;
  detail: string;
}> {
  if (state.analysis.status === 'checking') {
    return {
      label: '正在检查',
      detail: '正在本地读取和核对内容，完成前不会给出有效或无效结论。',
    };
  }
  if (state.analysis.reason === 'pending-card-context') {
    return {
      label: '等待角色卡',
      detail: '选择本地角色卡后，才能检查组件和已安装内容。',
    };
  }
  if (state.analysis.reason === 'unsupported-card') {
    return {
      label: '暂不支持完整检查',
      detail: '仍可保留通用本地预览，但当前不能给出角色卡兼容结论。',
    };
  }
  if (state.analysis.reason === 'snapshot-expired') {
    return {
      label: '需要刷新',
      detail: '公开内容已经过期，现有预览只读保留。刷新后需要重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'ended-reload-required') {
    return {
      label: '会话已结束',
      detail: '本地内容已经清除，请刷新页面后重新选择角色卡。',
    };
  }
  if (state.analysis.reason === 'check-incomplete') {
    return {
      label: '检查未完成',
      detail: '本次检查没有形成完整结论，不会把中断误报为依赖冲突。',
    };
  }
  if (state.analysis.reason === 'solver-not-implemented') {
    return {
      label: '尚无结论',
      detail: '已读取本地摘要，完整依赖检查尚未形成可展示的结论。',
    };
  }
  return {
    label: '正在准备',
    detail: '正在建立本地预览会话。角色卡内容不会离开当前设备。',
  };
}

function cardStatus(state: PreviewState): string {
  if (!state.card) return '尚未选择';
  if (state.card.status === 'exact') return '已识别角色卡';
  if (state.card.status === 'unsupported-card') return '仅通用只读预览';
  return '通用只读预览';
}

function createOverlay(
  state: PreviewState,
  error: WorkshopPreviewContextValue['error'],
): LocalPreviewDiagnosticOverlayViewModelV1 {
  const status = sessionStatus(state);
  const title = error ? '暂时无法完成本地检查' : status.label;
  const description = error?.message ?? status.detail;
  return {
    state: state.analysis.status === 'checking' ? 'checking' : 'no-verdict',
    title,
    description,
    ariaLive: 'polite',
    items: [],
    minimumConflict: null,
    highlightedNodeIds: [],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
    accessibleText: `${title}。${description}`,
  };
}

function createEmptyGraph(
  state: PreviewState,
): LocalPreviewGraphViewModelV1 {
  return {
    nodes: [],
    edges: [],
    unresolvedRelations: [],
    verdict: {
      status: 'no-verdict',
      verdict: null,
      reason: state.analysis.status === 'checking'
        ? 'checking'
        : 'pending-card-context',
      diagnosticCodes: [],
    },
    summary: {
      nodeCount: 0,
      edgeCount: 0,
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      conflictNodes: 0,
      blockedNodes: 0,
      unresolvedRelations: 0,
      accessibleText: '选择角色卡文件后，依赖关系会显示在这里。',
    },
  };
}

function hasDetailedState(state: PreviewState): boolean {
  return state.card !== null
    || state.installedReleases.length > 0
    || state.packageIntents.length > 0;
}

function hasUnprojectedChanges(state: PreviewState): boolean {
  return state.packageIntents.length > 0
    || state.locks > 0
    || state.exclusions > 0;
}

function PreviewProjection({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const { error, state } = preview;
  const overlay = createOverlay(state, error);
  const detailedState = hasDetailedState(state);
  const unprojectedChanges = hasUnprojectedChanges(state);

  /*
   * The current Worker contract exposes bounded summaries, not the strict
   * graph and unified-diff DTOs. Do not reconstruct private proposal state on
   * the main thread. Replace these honest seams when those DTOs land.
   */
  return (
    <div className={styles.projections}>
      {detailedState ? (
        <section
          aria-labelledby="local-preview-graph-title"
          className={styles.projectionPanel}
          data-projection="graph-pending"
        >
          <div className={styles.projectionHead}>
            <div>
              <h2 id="local-preview-graph-title">依赖关系</h2>
              <p>当前仅展示已经确认的本地摘要。</p>
            </div>
          </div>
          <LocalPreviewDiagnosticOverlay overlay={overlay} />
          <div className={styles.projectionEmpty}>
            <h3>依赖关系详情尚未准备完成</h3>
            <p>不会展示推测的节点、关系或结论。已识别数量仍保留在上方摘要中。</p>
          </div>
        </section>
      ) : (
        <LocalPreviewGraph graph={createEmptyGraph(state)} overlay={overlay} />
      )}

      {unprojectedChanges ? (
        <section
          aria-labelledby="local-preview-diff-title"
          className={styles.projectionPanel}
          data-projection="diff-pending"
        >
          <div className={styles.projectionHead}>
            <div>
              <h2 id="local-preview-diff-title">调整差异</h2>
              <p>已记录 {state.packageIntents.length} 项 package 调整。</p>
            </div>
          </div>
          <div className={styles.projectionEmpty}>
            <h3>详细差异正在准备</h3>
            <p>直接选择不会被描述成已经求解的结果，完整投影可用后再统一展示。</p>
          </div>
        </section>
      ) : (
        <LocalPreviewUnifiedDiff diff={{
          ...EMPTY_DIFF,
          summary: {
            ...EMPTY_DIFF.summary,
            unchangedNodes: state.installedReleases.length
              + (state.card?.coreVersion ? 1 : 0),
          },
        }} />
      )}
    </div>
  );
}

function LocalFilePicker({
  importing,
  preview,
  selectedFileName,
  setImporting,
  setSelectedFileName,
}: Readonly<{
  importing: boolean;
  preview: WorkshopPreviewContextValue;
  selectedFileName: string | null;
  setImporting(value: boolean): void;
  setSelectedFileName(value: string | null): void;
}>) {
  const inputId = useId();
  const descriptionId = useId();
  const { actions, state } = preview;
  const hasCard = state.card !== null;
  const fileSelectionDisabled = importing || state.readOnly;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.item(0);
    if (!file) return;
    setImporting(true);
    const imported = await actions.importCardFile(file);
    if (imported) setSelectedFileName(file.name);
    setImporting(false);
    input.value = '';
  }

  return (
    <section className={styles.importPanel} aria-labelledby="local-file-title">
      <div className={styles.panelHead}>
        <div>
          <h2 id="local-file-title">选择角色卡</h2>
          <p id={descriptionId}>SillyTavern JSON，最大 16 MiB</p>
        </div>
        <Badge variant="outline">当前标签页</Badge>
      </div>

      <div className={styles.fileBody}>
        <label
          className={styles.filePicker}
          data-disabled={fileSelectionDisabled || undefined}
          htmlFor={inputId}
        >
          <span>
            {importing
              ? '正在本地读取'
              : state.readOnly
                ? '刷新后重新选择'
                : hasCard ? '更换 JSON 文件' : '选择 JSON 文件'}
          </span>
        </label>
        <input
          accept=".json,application/json"
          aria-describedby={descriptionId}
          className={styles.fileInput}
          disabled={fileSelectionDisabled}
          id={inputId}
          onChange={(event) => {
            void handleFileChange(event);
          }}
          type="file"
        />
        <p className={styles.fileName} aria-live="polite">
          {selectedFileName
            ? `已读取：${selectedFileName}`
            : hasCard ? '当前会话已读取角色卡' : '尚未选择文件'}
        </p>
      </div>

      <ul className={styles.privacyFacts}>
        <li>正文不发送网络请求</li>
        <li>不写入浏览器或服务端存储</li>
        <li>不修改或导出角色卡</li>
      </ul>

      {hasCard ? (
        <p className={styles.replaceNote}>
          更换文件会清空当前调整、版本锁定、明确移除和撤销历史。
        </p>
      ) : null}
    </section>
  );
}

function LocalSessionSummary({
  importing,
  preview,
}: Readonly<{
  importing: boolean;
  preview: WorkshopPreviewContextValue;
}>) {
  const { actions, state } = preview;
  const status = sessionStatus(state);
  const card = state.card;

  return (
    <section className={styles.summaryPanel} aria-labelledby="local-summary-title">
      <div className={styles.panelHead}>
        <div>
          <h2 id="local-summary-title">当前预览</h2>
          <p>{status.detail}</p>
        </div>
        <Badge variant="outline">{status.label}</Badge>
      </div>

      <dl className={styles.cardFacts}>
        <div>
          <dt>角色卡识别</dt>
          <dd>{cardStatus(state)}</dd>
        </div>
        <div>
          <dt>Core 版本</dt>
          <dd>{card?.coreVersion ? `v${card.coreVersion}` : '待确认'}</dd>
        </div>
        <div>
          <dt>可见范围</dt>
          <dd>{card ? '角色卡文件内' : '等待文件'}</dd>
        </div>
      </dl>

      <dl className={styles.sessionStats} aria-label="本地预览统计">
        <div>
          <dt>已识别 package</dt>
          <dd>{state.installedReleases.length}</dd>
        </div>
        <div>
          <dt>准备中的调整</dt>
          <dd>{state.packageIntents.length}</dd>
        </div>
        <div>
          <dt>版本已锁定</dt>
          <dd>{state.locks}</dd>
        </div>
        <div>
          <dt>明确移除</dt>
          <dd>{state.exclusions}</dd>
        </div>
      </dl>

      {card ? (
        <section className={styles.entrySummary} aria-labelledby="managed-entry-title">
          <h3 id="managed-entry-title">内置条目匹配</h3>
          <dl>
            <div><dt>原样</dt><dd>{card.managedEntries.exact}</dd></div>
            <div><dt>已修改</dt><dd>{card.managedEntries.modified}</dd></div>
            <div><dt>匹配不唯一</dt><dd>{card.managedEntries.ambiguous}</dd></div>
            <div><dt>未匹配</dt><dd>{card.managedEntries.unmatched}</dd></div>
          </dl>
        </section>
      ) : null}

      <div className={styles.summaryActions}>
        <Button
          disabled={importing || state.readOnly || state.undoDepth === 0}
          onClick={() => void actions.undo()}
          type="button"
          variant="outline"
        >
          撤销上次调整
        </Button>
        <span>{state.undoDepth > 0 ? `可撤销 ${state.undoDepth} 次` : '没有可撤销的调整'}</span>
      </div>
    </section>
  );
}

export function LocalPreviewWorkspaceView({
  preview,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const [importing, setImporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);

  return (
    <main className={styles.workspace}>
      {preview.registrySnapshotSource === 'last-known-good' ? (
        <p className={styles.registryNotice} role="status">
          暂时无法检查更新，正在使用上次成功读取的内容。
        </p>
      ) : null}
      <div className={styles.setupGrid}>
        <LocalFilePicker
          importing={importing}
          preview={preview}
          selectedFileName={selectedFileName}
          setImporting={setImporting}
          setSelectedFileName={setSelectedFileName}
        />
        <LocalSessionSummary importing={importing} preview={preview} />
      </div>
      <PreviewProjection preview={preview} />
    </main>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
