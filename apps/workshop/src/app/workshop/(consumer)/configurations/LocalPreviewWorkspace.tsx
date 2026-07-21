'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from 'react';

import {
  LocalPreviewGraph,
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components';
import {
  useWorkshopPreview,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';
import styles from './local-preview-workspace.module.css';

type PreviewState = WorkshopPreviewContextValue['state'];

type EphemeralFileSelection = Readonly<{
  importing: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  selectedFileName: string | null;
  importFile(file: File): Promise<void>;
}>;

function useEphemeralFileSelection(
  actions: WorkshopPreviewContextValue['actions'],
): EphemeralFileSelection {
  const [importing, setImporting] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const actionRevision = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const clearVisibleFileState = useCallback(() => {
    actionRevision.current += 1;
    if (inputRef.current) inputRef.current.value = '';
    setImporting(false);
    setSelectedFileName(null);
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', clearVisibleFileState);
    return () => {
      window.removeEventListener('pagehide', clearVisibleFileState);
      actionRevision.current += 1;
    };
  }, [clearVisibleFileState]);

  const importFile = useCallback(async (file: File) => {
    const revision = ++actionRevision.current;
    setImporting(true);
    const imported = await actions.importCardFile(file);
    if (revision !== actionRevision.current) return;
    if (imported) setSelectedFileName(file.name);
    setImporting(false);
    if (inputRef.current) inputRef.current.value = '';
  }, [actions]);

  return {
    importing,
    inputRef,
    selectedFileName,
    importFile,
  };
}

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

function PreviewProjection({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const { error, state } = preview;
  const { projection } = state;
  return (
    <div className={styles.projections}>
      {error ? (
        <p className={styles.registryNotice} role="alert">{error.message}</p>
      ) : null}
      <LocalPreviewGraph graph={projection.graph} overlay={projection.overlay} />
      <LocalPreviewUnifiedDiff diff={projection.diff} />
    </div>
  );
}

function LocalFilePicker({
  preview,
  selection,
}: Readonly<{
  preview: WorkshopPreviewContextValue;
  selection: EphemeralFileSelection;
}>) {
  const inputId = useId();
  const descriptionId = useId();
  const { state } = preview;
  const { importing, inputRef, selectedFileName } = selection;
  const hasCard = state.card !== null;
  const fileSelectionDisabled = importing || state.readOnly;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.item(0);
    if (!file) return;
    await selection.importFile(file);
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
          ref={inputRef}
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
  const selection = useEphemeralFileSelection(preview.actions);

  return (
    <main className={styles.workspace}>
      {preview.registrySnapshotSource === 'last-known-good' ? (
        <p className={styles.registryNotice} role="status">
          暂时无法检查更新，正在使用上次成功读取的内容。
        </p>
      ) : null}
      <div className={styles.setupGrid}>
        <LocalFilePicker
          preview={preview}
          selection={selection}
        />
        <LocalSessionSummary importing={selection.importing} preview={preview} />
      </div>
      <PreviewProjection preview={preview} />
    </main>
  );
}

export function LocalPreviewWorkspace() {
  return <LocalPreviewWorkspaceView preview={useWorkshopPreview()} />;
}
