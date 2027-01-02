import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ConfigurationWorkbenchProps } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type { LocalPreviewDiagnosticOverlayItemV1 } from '@daoyuan/previewer/view-model';
import { LocalPreviewCopyFailureButton } from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { Button } from '@daoyuan/ui/button';

type FindingActions = NonNullable<ConfigurationWorkbenchProps['findingActions']>;
type PreviewState = WorkshopPreviewContextValue['state'];

const { dlcPackageId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/**
 * What saving the plan does for Workshop Injection beyond the changes Adjustments lists, and why it is part of the
 * plan. What is wrong now is a finding in Checks.
 */
export function usePlannedInjection({ card, poolPlan }: PreviewState): readonly string[] {
  const t = useTranslations(configurationWorkbenchMessages);
  const pending = card?.injection?.pending ?? [];
  const planned = pending.map((change) => {
    switch (change.kind) {
      case 'record': return t('injection.pending.record');
      case 'sync': return t('injection.pending.sync', { from: change.from, to: change.to });
      case 'restore': return t('injection.pending.restore', { count: change.entries });
    }
  });
  // A recovery already says why the plan includes the injection.
  if (poolPlan && !pending.some(({ kind }) => kind === 'record')) {
    planned.push(t(!card?.bundleControls ? `pool.${poolPlan}`
      : card.bundleControls.directoryChanged ? `injection.${poolPlan}` : `injection.rosters.${poolPlan}`));
  }
  // Scripts before the shared assessment refuse another card version's records, and the page can't tell which are loaded.
  if (card?.injection?.live?.reason === null && pending.length > 0) {
    planned.unshift(t(pending.some(({ kind }) => kind === 'sync') ? 'injection.live.sync' : 'injection.live'));
  }
  return planned;
}

/** The planned injection, with the way to leave it out while the plan only suggests it. */
export function PlannedInjection({ preview, disabled }: Readonly<{ preview: WorkshopPreviewContextValue; disabled: boolean }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const { state, actions } = preview;
  const planned = usePlannedInjection(state);
  if (planned.length === 0) return null;
  return (
    <div className="grid justify-items-start gap-2 text-sm wrap-anywhere">
      {planned.map(text => <p key={text}>{text}</p>)}
      {/* An installed or chosen injection has no such answer, because leaving it out would uninstall it. */}
      {state.poolPlan === 'suggested' && (
        <Button
          disabled={disabled}
          onClick={() => void actions.setPackageIntent(dlcPackageId, { operation: 'remove' })}
          size="sm"
          type="button"
          variant="outline"
        >
          {t(state.card?.bundleControls ? 'injection.decline' : 'pool.decline')}
        </Button>
      )}
    </div>
  );
}

function rejectionReport(items: readonly LocalPreviewDiagnosticOverlayItemV1[]): FindingActions {
  for (const { code, details } of items) {
    const rejection = details.find(detail => detail.kind === 'tavern-apply-rejection');
    if (!rejection) continue;
    const { code: failureCode, packageId, entryId, evidence } = rejection;
    return { [code]: <LocalPreviewCopyFailureButton failure={{ code: failureCode, packageId, entryId, evidence }} /> };
  }
  return {};
}

/** What only the session can offer for a finding: a declined recovery to take back, or a failed read's report to copy. */
export function useFindingActions({ state, actions }: WorkshopPreviewContextValue, disabled: boolean): FindingActions {
  const t = useTranslations(configurationWorkbenchMessages);
  const { card, poolFallback, poolPlan, projection: { overlay } } = state;
  const originals = card?.originalsUnavailable && (
    <LocalPreviewCopyFailureButton failure={{ code: 'card-originals-unavailable', ...card.originalsUnavailable }} />
  );
  return {
    ...rejectionReport(overlay.items),
    CARD_ORIGINALS_UNAVAILABLE: originals,
    REPLACEMENT_ORIGINAL_UNAVAILABLE: originals,
    CHARACTER_POOL_UPDATE_UNAVAILABLE: poolFallback && (
      <LocalPreviewCopyFailureButton failure={{ code: 'optional-pool-unavailable', ...poolFallback }} />
    ),
    DIRECTORY_FILTERING_UNAVAILABLE: poolPlan === 'static' && card?.injection?.live?.recovery === 'record' && (
      <Button
        disabled={disabled}
        onClick={() => void actions.setPackageIntent(dlcPackageId, { operation: 'add-unlocked' })}
        size="sm"
        type="button"
        variant="outline"
      >
        {t('injection.add')}
      </Button>
    ),
  };
}
