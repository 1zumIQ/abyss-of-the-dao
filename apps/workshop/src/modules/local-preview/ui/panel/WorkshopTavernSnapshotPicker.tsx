'use client';

import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import {
  Check,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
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
  presentWorkshopTavernActionError,
  shouldReportWorkshopTavernActionError,
  type WorkshopTavernAction,
} from '@/modules/local-preview/client/tavern-action-error';
import {
  reportWorkshopTavernClientFailure,
  type WorkshopTavernClientFailureOperation,
} from '@/modules/local-preview/client/tavern-console-diagnostics';
import {
  isLocalPreviewVerdictApplicableV1,
} from '@/modules/local-preview/ui/view-model';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import styles from './workshop-preview-panel.module.css';

type PreparedState = Readonly<{
  preview: WorkshopTavernPreparedApplyV1;
  revision: number;
  releaseId: string;
  generation: number;
}>;

type TavernActionFailureOperation = Extract<
  WorkshopTavernClientFailureOperation,
  `tavern_${string}`
>;

function reportAndPresentTavernActionFailure(
  error: unknown,
  action: WorkshopTavernAction,
  operation: TavernActionFailureOperation,
): string {
  if (shouldReportWorkshopTavernActionError(error)) {
    reportWorkshopTavernClientFailure(error, operation);
  }
  return presentWorkshopTavernActionError(action, error);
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
    && preview.tavernSnapshotAvailable
    && prepared.revision === preview.revision
    && prepared.releaseId === state.releaseId
    && prepared.generation === state.generation
    ? prepared.preview
    : null;

  async function capture(): Promise<void> {
    if (state.status !== 'ready' || capturing) return;
    setActionError(null);
    setPrepared(null);
    setApplyState(null);
    setCapturing(true);
    try {
      await preview.actions.cancelTavernPrepared();
      const snapshot = await bridge.captureSnapshot();
      if (!await preview.actions.importTavernSnapshot(snapshot)) {
        setActionError('读取的 Tavern 内容未能完成检查，请重试。');
      }
    } catch (error) {
      setActionError(reportAndPresentTavernActionFailure(
        error,
        'capture',
        'tavern_capture_snapshot',
      ));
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
      setActionError(reportAndPresentTavernActionFailure(
        error,
        'prepare',
        'tavern_prepare_apply',
      ));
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
      await preview.actions.applyTavernPrepared(
        preparedPreview.previewId,
        setApplyState,
      );
    } catch (error) {
      setActionError(reportAndPresentTavernActionFailure(
        error,
        'apply',
        'tavern_apply_prepared',
      ));
    } finally {
      setPrepared(null);
      setApplyState(null);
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
      setActionError(reportAndPresentTavernActionFailure(
        error,
        'cancel',
        'tavern_cancel_prepared',
      ));
    }
  }

  const hasCard = preview.state.card !== null;
  const tavernActionLabel = capturing
    ? '读取中'
    : hasCard ? '重新读取' : '读取当前角色';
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
      {capturing ? (
        <LoadingIcon data-icon="inline-start" />
      ) : (
        <RefreshCw aria-hidden="true" data-icon="inline-start" />
      )}
      {tavernActionLabel}
    </Button>
  ) : state.status === 'connecting' ? (
    <Button disabled type="button" variant="outline">
      <LoadingIcon data-icon="inline-start" />
      连接中
    </Button>
  ) : state.status === 'invalidated' ? (
    <Button disabled type="button" variant="destructive">
      会话已失效
    </Button>
  ) : null;

  const canPrepare = state.status === 'ready'
    && preview.tavernSnapshotAvailable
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
      {preparing ? (
        <LoadingIcon data-icon="inline-start" />
      ) : (
        <Upload aria-hidden="true" data-icon="inline-start" />
      )}
      {preparing ? '验证中' : '应用到 SillyTavern'}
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
        {applying ? (
          <LoadingIcon data-icon="inline-start" />
        ) : (
          <Check aria-hidden="true" data-icon="inline-start" />
        )}
        {applying ? '正在应用到 SillyTavern' : '确认应用到 SillyTavern'}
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
        {capturing ? (
          <LoadingIcon data-icon="inline-start" />
        ) : (
          <RefreshCw aria-hidden="true" data-icon="inline-start" />
        )}
      </button>
      {canPrepare ? (
        <button
          aria-label={preparing ? '验证中' : '应用到 SillyTavern'}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={capturing || preparing || applying}
          onClick={() => {
            void prepare();
          }}
          title={preparing ? '验证中' : '应用到 SillyTavern'}
          type="button"
        >
          {preparing ? (
            <LoadingIcon data-icon="inline-start" />
          ) : (
            <Upload aria-hidden="true" data-icon="inline-start" />
          )}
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
          <X aria-hidden="true" data-icon="inline-start" />
        </button>
      ) : null}
      {preparedPreview ? (
        <button
          aria-label={applying ? '正在应用到 SillyTavern' : '确认应用到 SillyTavern'}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={applying}
          onClick={() => {
            void apply();
          }}
          title={applying ? '正在应用到 SillyTavern' : '确认应用到 SillyTavern'}
          type="button"
        >
          {applying ? (
            <LoadingIcon data-icon="inline-start" />
          ) : (
            <Check aria-hidden="true" data-icon="inline-start" />
          )}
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
        <section aria-label="SillyTavern 应用状态" className={styles.previewActions}>
          <span aria-live="polite">
            {applyState
              ? applyState.state === 'preflight'
                ? '正在重新检查本地状态'
                : applyState.state === 'mutating'
                  ? '正在写入 SillyTavern，请勿关闭'
                  : '正在核对 SillyTavern 写入结果'
              : `${preview.state.projection.diff.summary.accessibleText}；已锁定本次预览，确认后会应用以上调整`}
          </span>
        </section>
      ) : null}
    </>
  ) : null;

  return children({ action, details, mobileAction, previewAction });
}
