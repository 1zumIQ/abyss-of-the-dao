'use client';

import { Button } from '@daoyuan/ui/button';
import { Check, RotateCcw, Upload, X } from 'lucide-react';
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  getBrowserWorkshopTavernBridgeClient,
  type WorkshopTavernApplyStateV1,
  type WorkshopTavernPreparedApplyV1,
} from '@/modules/local-preview/client/tavern-bridge';
import {
  isActionableWorkshopTavernActionError,
  presentWorkshopTavernActionError,
} from '@/modules/local-preview/client/tavern-action-error';
import {
  isLocalPreviewVerdictApplicableV1,
} from '@/modules/local-preview/ui/view-model';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { reportWorkshopClientFailure } from '@/platform/observability/client';

import styles from './workshop-preview-panel.module.css';

type PreparedState = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  revision: number;
  releaseId: string;
  generation: number;
}>;

type TavernActionFailureOperation =
  | 'tavern_apply_prepared'
  | 'tavern_cancel_prepared'
  | 'tavern_capture_snapshot'
  | 'tavern_prepare_apply';

function reportTavernActionFailure(
  error: unknown,
  operation: TavernActionFailureOperation,
): void {
  if (!isActionableWorkshopTavernActionError(error)) return;
  reportWorkshopClientFailure(error, {
    subsystem: 'session',
    operation,
  }, { capture: false });
}

export interface WorkshopTavernSnapshotPickerRenderProps {
  action: ReactNode;
  details: ReactNode;
  mobileAction: ReactNode;
  previewAction: ReactNode;
}

export function WorkshopTavernSnapshotPicker({
  children,
  preview,
}: Readonly<{
  children(props: WorkshopTavernSnapshotPickerRenderProps): ReactNode;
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
  useEffect(() => bridge.connect(), [bridge]);
  const state = useSyncExternalStore(
    bridge.subscribe,
    bridge.getSnapshot,
    bridge.getServerSnapshot,
  );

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
      reportTavernActionFailure(error, 'tavern_capture_snapshot');
      setActionError(presentWorkshopTavernActionError('capture', error));
    } finally {
      setCapturing(false);
    }
  }

  async function prepare(): Promise<void> {
    if (state.status !== 'ready' || preparing || applying) return;
    setActionError(null);
    setApplyState(null);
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
      reportTavernActionFailure(error, 'tavern_prepare_apply');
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
      reportTavernActionFailure(error, 'tavern_apply_prepared');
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
      reportTavernActionFailure(error, 'tavern_cancel_prepared');
      setActionError(presentWorkshopTavernActionError('cancel', error));
    }
  }

  const hasCard = preview.state.card !== null;
  const tavernActionLabel = capturing
    ? '正在读取'
    : hasCard ? '重新加载' : '读取当前角色';
  const actionDisabled = capturing
    || preparing
    || applying
    || preview.state.readOnly;

  const action = state.status === 'ready' ? (
    <Button
      disabled={actionDisabled}
      onClick={() => {
        void capture();
      }}
      type="button"
      variant={hasCard ? 'outline' : 'default'}
    >
      {tavernActionLabel}
    </Button>
  ) : state.status === 'connecting' ? (
    <Button disabled type="button" variant="outline">
      正在连接
    </Button>
  ) : state.status === 'invalidated' ? (
    <Button disabled type="button" variant="destructive">
      会话已失效
    </Button>
  ) : null;

  const canPrepare = state.status === 'ready'
    && isLocalPreviewVerdictApplicableV1(preview.state.analysis)
    && preparedPreview === null;

  const previewAction = canPrepare ? (
    <Button
      disabled={capturing || preparing || applying}
      onClick={() => {
        void prepare();
      }}
      type="button"
    >
      {preparing ? '正在验证安装内容' : '准备应用到 Tavern'}
    </Button>
  ) : preparedPreview ? (
    <>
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
      <Button
        disabled={applying}
        onClick={() => {
          void apply();
        }}
        type="button"
      >
        {applying ? '正在应用' : '确认应用'}
      </Button>
    </>
  ) : null;

  const mobileAction = state.status === 'ready' ? (
    <>
      <button
        aria-label={tavernActionLabel}
        className={`c-mobile-topbar__action${previewAction ? '' : ' c-mobile-topbar__action--highlight'}`}
        disabled={actionDisabled}
        onClick={() => {
          void capture();
        }}
        title={tavernActionLabel}
        type="button"
      >
        <RotateCcw aria-hidden="true" />
      </button>
      {canPrepare ? (
        <button
          aria-label={preparing ? '正在验证安装内容' : '准备应用到 Tavern'}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={capturing || preparing || applying}
          onClick={() => {
            void prepare();
          }}
          title={preparing ? '正在验证安装内容' : '准备应用到 Tavern'}
          type="button"
        >
          <Upload aria-hidden="true" />
        </button>
      ) : null}
      {preparedPreview && applyState?.dismissible !== false ? (
        <button
          aria-label="取消应用"
          className="c-mobile-topbar__action"
          disabled={applying}
          onClick={() => {
            void cancel();
          }}
          title="取消应用"
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
      {preparedPreview ? (
        <button
          aria-label={applying ? '正在应用' : '确认应用到 Tavern'}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={applying}
          onClick={() => {
            void apply();
          }}
          title={applying ? '正在应用' : '确认应用到 Tavern'}
          type="button"
        >
          <Check aria-hidden="true" />
        </button>
      ) : null}
    </>
  ) : null;

  const details = actionError || preparedPreview ? (
    <>
      {actionError ? (
        <WorkshopNotice role="alert" tone="warning">
          {actionError}
        </WorkshopNotice>
      ) : null}
      {preparedPreview ? (
        <section aria-label="Tavern 应用状态" className={styles.previewActions}>
          <span aria-live="polite">
            {applyState
              ? applyState.state === 'preflight'
                ? '正在重新检查本地状态'
                : applyState.state === 'mutating'
                  ? '正在写入 Tavern，请勿关闭'
                  : '正在核对写入结果'
              : `${preview.state.projection.diff.summary.accessibleText}；已锁定本次预览（${preparedPreview.planHash.slice(0, 12)}…）`}
          </span>
        </section>
      ) : null}
    </>
  ) : null;

  return children({ action, details, mobileAction, previewAction });
}
