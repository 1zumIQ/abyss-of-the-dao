'use client';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { tavernSnapshotMessages } from './tavern-snapshot-messages';

import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { MobileShellDockAction, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import {
  Check,
  RefreshCw,
  Save,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
} from 'react';

import {
  type WorkshopPreviewContextValue,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useReplaceGuard } from '@daoyuan/previewer/workshop/session/useReplaceGuard';
import { isWorkshopTavernApplyPhaseDismissible } from '@daoyuan/domain/tavern/apply-status';

import { TavernApplyFeedback, TavernFailureNotice, useTavernFailure } from './TavernApplyFeedback';

export interface TavernSnapshotPickerRenderProps {
  action: ReactNode;
  /** Dock actions for the configuration page: read, then the save flow. */
  mobileAction: ReactNode;
  /** Dock actions for the save flow alone, on consumer pages. */
  mobileApplyAction: ReactNode;
  /** Menu rows the configuration page adds while the dock is busy with a save. */
  mobileMenuItems: readonly MobileShellMenuItem[];
  previewAction: ReactNode;
  /** The last read's or save's failure, for the phone layers that cover its toast. */
  phoneNotice: ReactNode;
}

export function TavernSnapshotPicker({
  children,
  onReview,
  preview,
}: Readonly<{
  children(props: TavernSnapshotPickerRenderProps): ReactNode;
  /** Shows what a prepared save changes; omitted where the page has no place for it. */
  onReview?: (() => void) | undefined;
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
  const initialCaptureHandled = useRef(false);

  useEffect(() => {
    // The session reports a bridge that cannot start and shows it as the bridge state.
    fork(portStep(() => preview.actions.activateTavernBridge()), { onFailure: () => undefined });
  }, [preview.actions]);

  const { bridge: state, operation, snapshotAvailable } = preview.tavern;
  const { dialog, losing, replace } = useReplaceGuard(preview, 'tavern');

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
      || losing
      || preview.state.readOnly
    ) return;

    void preview.actions.captureTavernSnapshot();
  }, [
    losing,
    operation.status,
    preview.actions,
    preview.state.analysis.reason,
    preview.state.analysis.status,
    preview.state.readOnly,
    snapshotAvailable,
    state.status,
  ]);

  const captureTavernSnapshot = useCallback(() => {
    replace(() => void preview.actions.captureTavernSnapshot());
  }, [preview.actions, replace]);
  const failure = useTavernFailure(preview, captureTavernSnapshot);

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
  const readLabel = hasCard ? t("read_again") : t("read_current_character");
  const readingLabel = t("busy_label", { label: t("reading") });
  const actionDisabled = capturing
    || preparing
    || applying
    || preview.state.readOnly;

  const endedLabel = state.status === 'failed'
    ? t('connection_failed')
    : state.status === 'invalidated' ? t('session_expired') : null;

  const action = state.status === 'ready' ? (
    <Button
      disabled={actionDisabled}
      onClick={captureTavernSnapshot}
      type="button"
      variant={hasCard ? 'outline' : 'default'}
    >
      {capturing ? (
        <LoadingIcon data-icon="inline-start" />
      ) : (
        <RefreshCw aria-hidden="true" data-icon="inline-start" />
      )}
      {/* Both labels size the same cell, even when the font exceeds the bar's minimum width. */}
      <span className="inline-grid justify-items-center">
        <span className="col-start-1 row-start-1 aria-hidden:invisible" aria-hidden={capturing}>{readLabel}</span>
        <span className="col-start-1 row-start-1 aria-hidden:invisible" aria-hidden={!capturing}>{readingLabel}</span>
      </span>
    </Button>
  ) : state.status === 'connecting' ? (
    <Button disabled type="button" variant="outline">
      <LoadingIcon data-icon="inline-start" />
      {t("busy_label", { label: t("connecting") })}</Button>
  ) : endedLabel !== null ? (
    <Button disabled type="button" variant="destructive">{endedLabel}</Button>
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
        <Save aria-hidden="true" data-icon="inline-start" />
      )}
      {preparing ? t("busy_label", { label: t("verifying") }) : t("apply")}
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
          <X aria-hidden="true" data-icon="inline-start" />
          {t("cancel")}
        </Button>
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
        {applying ? t("busy_label", { label: t("applying") }) : t("confirm_apply")}
      </Button>
    </>
  ) : null;

  // Phones put the save flow in the shell's floating dock as labelled actions, one primary at a time.
  const mobileApplyAction = canPrepare || preparedPreview ? (
    <>
      {canPrepare ? (
        <MobileShellDockAction
          disabled={capturing || applying}
          icon={<Save aria-hidden="true" />}
          loading={preparing}
          onClick={() => {
            void preview.actions.prepareTavernApply();
          }}
          variant="primary"
        >
          {preparing ? t("busy_label", { label: t("verifying") }) : t("apply_to_sillytavern")}
        </MobileShellDockAction>
      ) : null}
      {preparedPreview && applyDismissible ? (
        <MobileShellDockAction
          aria-label={t("cancel_apply")}
          icon={<X aria-hidden="true" />}
          onClick={() => {
            void preview.actions.cancelTavernPrepared();
          }}
        >
          {t("cancel")}
        </MobileShellDockAction>
      ) : null}
      {preparedPreview ? (
        <MobileShellDockAction
          aria-label={applying ? t("applying_to_sillytavern") : t("confirm_apply_to_sillytavern")}
          icon={<Check aria-hidden="true" />}
          loading={applying}
          onClick={() => {
            void preview.actions.applyTavernPrepared(preparedPreview.previewId);
          }}
          variant="primary"
        >
          {applying ? t("busy_label", { label: t("applying_to_sillytavern") }) : t("confirm_apply")}
        </MobileShellDockAction>
      ) : null}
    </>
  ) : null;

  // While a save waits for confirmation the dock holds Cancel and Confirm, so Read moves into the menu.
  const mobileAction = state.status === 'ready' ? (
    <>
      {preparedPreview ? null : (
        <MobileShellDockAction
          disabled={actionDisabled}
          icon={<RefreshCw aria-hidden="true" />}
          loading={capturing}
          onClick={captureTavernSnapshot}
          variant={canPrepare ? 'secondary' : 'primary'}
        >
          {capturing ? readingLabel : readLabel}
        </MobileShellDockAction>
      )}
      {mobileApplyAction}
    </>
  ) : state.status === 'connecting' ? (
    // The dock keeps the page task's place while the session connects or after it ended.
    <MobileShellDockAction icon={<RefreshCw aria-hidden="true" />} loading>
      {t("busy_label", { label: t("connecting") })}
    </MobileShellDockAction>
  ) : endedLabel !== null ? (
    <MobileShellDockAction disabled icon={<TriangleAlert aria-hidden="true" />} variant="destructive">
      {endedLabel}
    </MobileShellDockAction>
  ) : null;

  const mobileMenuItems: readonly MobileShellMenuItem[] = state.status === 'ready' && preparedPreview ? [{
    kind: 'action',
    key: 'tavern-read-again',
    label: readLabel,
    icon: RefreshCw,
    disabled: actionDisabled,
    onSelect: captureTavernSnapshot,
  }] : [];

  return (
    <>
      {children({
        action, mobileAction, mobileApplyAction, mobileMenuItems, previewAction,
        phoneNotice: failure && <TavernFailureNotice failure={failure} />,
      })}
      <TavernApplyFeedback failure={failure} onReview={onReview} preview={preview} />
      {dialog}
    </>
  );
}
