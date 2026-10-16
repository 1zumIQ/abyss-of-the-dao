'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { tavernSnapshotMessages } from '@/modules/local-preview/ui/panel/tavern-snapshot-messages';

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

import { WorkshopTavernApplyFeedback } from './WorkshopTavernApplyFeedback';

export interface WorkshopTavernSnapshotPickerRenderProps {
  action: ReactNode;
  details: ReactNode;
  mobileAction: ReactNode;
  mobileApplyAction: ReactNode;
  previewAction: ReactNode;
}

export function WorkshopTavernSnapshotPicker({
  children,
  preview,
}: Readonly<{
  children(props: WorkshopTavernSnapshotPickerRenderProps): ReactNode;
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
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

  const hasCard = preview.state.card !== null;
  const tavernActionLabel = capturing
    ? t("reading")
    : hasCard ? t("read_again") : t("read_current_character");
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
      {t("connecting")}</Button>
  ) : state.status === 'invalidated' ? (
    <Button disabled type="button" variant="destructive">
      {t("session_expired")}</Button>
  ) : null;

  const canPrepare = state.status === 'ready'
    && snapshotAvailable
    && preview.state.projection.capabilities.tavernApply !== null
    && preparedPreview === null;

  const previewAction = canPrepare ? (
    <Button
      aria-label={preparing ? t("verifying") : t("apply_to_sillytavern")}
      disabled={capturing || preparing || applying}
      onClick={() => {
        void preview.actions.prepareTavernApply();
      }}
      type="button"
      title={preparing ? t("verifying") : t("apply_to_sillytavern")}
    >
      {preparing ? (
        <LoadingIcon data-icon="inline-start" />
      ) : (
        <Upload aria-hidden="true" data-icon="inline-start" />
      )}
      {preparing ? t("verifying") : t("apply")}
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
          {t("cancel")}</Button>
      ) : null}
      <Button
        aria-label={applying ? t("applying_to_sillytavern") : t("confirm_apply_to_sillytavern")}
        disabled={applying}
        onClick={() => {
          void preview.actions.applyTavernPrepared(preparedPreview.previewId);
        }}
        type="button"
        title={applying ? t("applying_to_sillytavern") : t("confirm_apply_to_sillytavern")}
      >
        {applying ? (
          <LoadingIcon data-icon="inline-start" />
        ) : (
          <Check aria-hidden="true" data-icon="inline-start" />
        )}
        {applying ? t("applying") : t("confirm_apply")}
      </Button>
    </>
  ) : null;

  const mobileApplyAction = canPrepare || preparedPreview ? (
    <>
      {canPrepare ? (
        <button
          aria-label={preparing ? t("verifying") : t("apply_to_sillytavern")}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={capturing || preparing || applying}
          onClick={() => {
            void preview.actions.prepareTavernApply();
          }}
          title={preparing ? t("verifying") : t("apply_to_sillytavern")}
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
          aria-label={t("cancel_apply")}
          className="c-mobile-topbar__action"
          onClick={() => {
            void preview.actions.cancelTavernPrepared();
          }}
          title={t("cancel_apply")}
          type="button"
        >
          <X aria-hidden="true" data-icon="inline-start" />
        </button>
      ) : null}
      {preparedPreview ? (
        <button
          aria-label={applying ? t("applying_to_sillytavern") : t("confirm_apply_to_sillytavern")}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          disabled={applying}
          onClick={() => {
            void preview.actions.applyTavernPrepared(preparedPreview.previewId);
          }}
          title={applying ? t("applying_to_sillytavern") : t("confirm_apply_to_sillytavern")}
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
      {mobileApplyAction}
    </>
  ) : null;

  return (
    <>
      {children({ action, details: null, mobileAction, mobileApplyAction, previewAction })}
      <WorkshopTavernApplyFeedback preview={preview} />
    </>
  );
}
