'use client';

import { Button } from '@daoyuan/ui/button';
import {
  useState,
  useSyncExternalStore,
} from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
  presentWorkshopTavernActionError,
  type WorkshopTavernApplyStateV1,
  type WorkshopTavernPreparedApplyV1,
} from '@/modules/local-preview/client';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { WorkshopPreviewNotice } from './WorkshopPreviewNotice';
import styles from './workshop-preview-panel.module.css';

type PreparedState = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  revision: number;
  releaseId: string;
  generation: number;
}>;

export function WorkshopTavernSnapshotPicker({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const [capturing, setCapturing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedState | null>(null);
  const [applyState, setApplyState] =
    useState<WorkshopTavernApplyStateV1 | null>(null);
  const bridge = getBrowserWorkshopTavernBridgeClient();
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );

  if (state.status === 'unavailable') return null;
  const preparedPreview = prepared
    && state.status === 'ready'
    && prepared.revision === preview.revision
    && prepared.releaseId === state.releaseId
    && prepared.generation === state.generation
    ? prepared.preview
    : null;

  async function capture(): Promise<void> {
    if (state.status !== 'ready' || capturing) return;
    setActionError(null);
    setCapturing(true);
    try {
      const snapshot = await bridge.captureSnapshot();
      await preview.actions.importTavernSnapshot(snapshot);
    } catch (error) {
      setActionError(presentWorkshopTavernActionError('capture', error));
    } finally {
      setCapturing(false);
    }
  }

  async function prepare(): Promise<void> {
    if (state.status !== 'ready' || preparing || applying) return;
    setActionError(null);
    setPreparing(true);
    try {
      const next = await preview.actions.prepareTavernApply();
      setPrepared(next ? {
        preview: next,
        revision: preview.revision,
        releaseId: state.releaseId,
        generation: state.generation,
      } : null);
    } catch (error) {
      setActionError(presentWorkshopTavernActionError('prepare', error));
    } finally {
      setPreparing(false);
    }
  }

  async function apply(): Promise<void> {
    if (state.status !== 'ready' || !preparedPreview || applying) return;
    setActionError(null);
    setApplying(true);
    setApplyState(null);
    try {
      if (await preview.actions.applyTavernPrepared(
        preparedPreview.previewId,
        setApplyState,
      )) {
        setPrepared(null);
      }
    } catch (error) {
      setActionError(presentWorkshopTavernActionError('apply', error));
    } finally {
      setApplying(false);
    }
  }

  async function cancel(): Promise<void> {
    setPrepared(null);
    setApplyState(null);
    setActionError(null);
    try {
      await preview.actions.cancelTavernPrepared();
    } catch (error) {
      setActionError(presentWorkshopTavernActionError('cancel', error));
    }
  }

  const status = state.status === 'ready'
    ? preview.state.card === null
      ? '已连接本地 Tavern，可以读取当前角色。'
      : '当前会话已读取 Tavern 角色；角色切换后请重新读取。'
    : state.status === 'connecting'
      ? '正在连接本地 Tavern controller。'
      : '本地 Tavern 会话已失效，请在父窗口重新加载。';

  return (
    <section className={styles.filePanel} aria-label="Tavern 当前角色">
      <div className={styles.componentHead}>
        <div>
          <h2>Tavern 当前角色</h2>
          <p aria-live="polite">{status}</p>
        </div>
      </div>
      {state.status === 'ready' ? (
        <div className={styles.fileBody}>
          {actionError ? (
            <WorkshopPreviewNotice role="alert" tone="warning">
              {actionError}
            </WorkshopPreviewNotice>
          ) : null}
          <Button
            disabled={
              capturing
              || preparing
              || applying
              || preview.state.readOnly
            }
            onClick={() => {
              void capture();
            }}
            type="button"
            variant="outline"
          >
            {capturing ? '正在读取' : '读取当前角色'}
          </Button>
          <p className={styles.fileName}>
            本地内容只进入当前 iframe 与 Worker 内存。
          </p>
          {preview.state.analysis.status === 'verdict'
            && preview.state.analysis.verdict === 'valid'
            && preparedPreview === null ? (
              <Button
                disabled={capturing || preparing || applying}
                onClick={() => {
                  void prepare();
                }}
                type="button"
              >
                {preparing ? '正在验证安装内容' : '准备应用到 Tavern'}
              </Button>
            ) : null}
          {preparedPreview ? (
            <div className={styles.fileBody}>
              <p className={styles.fileName}>
                已锁定本次预览（{preparedPreview.planHash.slice(0, 12)}…），确认后才会写入。
              </p>
              {applyState ? (
                <p aria-live="polite" className={styles.fileName}>
                  {applyState.state === 'preflight'
                    ? '正在重新检查本地状态'
                    : applyState.state === 'mutating'
                      ? '正在写入 Tavern，请勿关闭'
                      : '正在核对写入结果'}
                </p>
              ) : null}
              <Button
                disabled={applying}
                onClick={() => {
                  void apply();
                }}
                type="button"
              >
                {applying ? '正在应用' : '确认应用'}
              </Button>
              {applyState?.dismissible !== false ? (
                <Button
                  disabled={applying}
                  onClick={() => {
                    void cancel();
                  }}
                  type="button"
                  variant="outline"
                >
                  取消
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
