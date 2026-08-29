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
  useRef,
} from 'react';

import {
  isWorkshopTavernApplyPhaseDismissible,
  type WorkshopPreviewContextValue,
} from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import styles from './workshop-preview-panel.module.css';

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
  const initialCaptureHandled = useRef(false);

  useEffect(() => {
    void preview.actions.activateTavernBridge().catch(() => undefined);
  }, [preview.actions]);

  const { bridge: state, operation, snapshotAvailable } = preview.tavern;

  useEffect(() => {
    if (
      initialCaptureHandled.current
      || preview.state.analysis.reason === 'initializing'
      || preview.state.analysis.status === 'checking'
      || state.status !== 'ready'
    ) return;

    initialCaptureHandled.current = true;
    if (
      operation.status !== 'idle'
      || snapshotAvailable
      || preview.state.readOnly
    ) return;

    void preview.actions.captureTavernSnapshot();
  }, [
    operation.status,
    preview.actions,
    preview.state.analysis.reason,
    preview.state.analysis.status,
    preview.state.readOnly,
    snapshotAvailable,
    state.status,
  ]);

  const capturing = operation.status === 'capturing';
  const preparing = operation.status === 'preparing';
  const applying = operation.status === 'applying';
  const preparedPreview = operation.status === 'prepared'
    || operation.status === 'applying'
    ? operation.preview
    : null;
  const applyState = operation.status === 'applying'
    ? operation.state
    : null;
  const applyDismissible = applyState === null
    || isWorkshopTavernApplyPhaseDismissible(applyState.state);
  const actionError = operation.status === 'failed'
    ? operation.message
    : null;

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
        void preview.actions.captureTavernSnapshot();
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
    && snapshotAvailable
    && preview.state.projection.capabilities.tavernApply !== null
    && preparedPreview === null;

  const previewAction = canPrepare ? (
    <Button
      disabled={capturing || preparing || applying}
      onClick={() => {
        void preview.actions.prepareTavernApply();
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
      {applyDismissible ? (
        <Button
          onClick={() => {
            void preview.actions.cancelTavernPrepared();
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
          void preview.actions.applyTavernPrepared(preparedPreview.previewId);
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
          void preview.actions.captureTavernSnapshot();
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
            void preview.actions.prepareTavernApply();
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
      {preparedPreview && applyDismissible ? (
        <button
          aria-label="取消应用"
          className="c-mobile-topbar__action"
          onClick={() => {
            void preview.actions.cancelTavernPrepared();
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
            void preview.actions.applyTavernPrepared(preparedPreview.previewId);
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
