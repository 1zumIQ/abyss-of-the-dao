import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

/** Whether chat filters the card's directories now, apart from what saving the current plan does about it. */
export function useInjectionNotice({ card, poolPlan, projection }: WorkshopPreviewContextValue['state']): Readonly<{
  live: string | null;
  plan: readonly string[];
  /**
   * The other answer to a suggested injection: decline it, or accept a recovery declined before. An installed
   * or chosen injection has none, because leaving it out would uninstall it.
   */
  answer: 'remove' | 'add-unlocked' | null;
}> {
  const t = useTranslations(configurationWorkbenchMessages);
  const { locale } = useLocale();
  const live = card?.injection?.live;
  const pending = card?.injection?.pending ?? [];
  const plan = pending.map((change) => {
    switch (change.kind) {
      case 'record': return t('injection.pending.record');
      case 'sync': return t('injection.pending.sync', { from: change.from, to: change.to });
      case 'restore': return t('injection.pending.restore', { count: change.entries });
    }
  });
  const recovering = pending.some(({ kind }) => kind === 'record');
  // A recovery already says why the plan includes the injection.
  if (poolPlan && !recovering) {
    plan.push(t(!card?.bundleControls ? `pool.${poolPlan}`
      : card.bundleControls.directoryChanged ? `injection.${poolPlan}` : `injection.rosters.${poolPlan}`));
  }
  // A proposed entry finding already names the broken read. After a restore,
  // the captured warning still describes chat, but no longer calls for another edit.
  const entryCheck = live?.reason === 'rows-invalid' ? 'WORLDBOOK_DIRECTORY_INVALID'
    : live?.reason === 'controller-incomplete' || live?.reason === 'controller-changed' || live?.reason === 'controller-original'
      ? 'CHARACTER_POOL_SLOT_INVALID' : null;
  const covered = entryCheck && (pending.some(({ kind }) => kind === 'restore')
    || projection.overlay.items.some(({ code }) => code === entryCheck));
  const unfiltered = live && !covered ? describeDirectoryInjection(live, locale, { besidePlan: true }) : null;
  // Scripts before the shared assessment refuse another card version's records, and the page can't tell which are loaded.
  const filtered = pending.some(({ kind }) => kind === 'sync') ? 'injection.live.sync' : 'injection.live';
  return {
    live: unfiltered ?? (live?.reason === null && pending.length > 0 ? t(filtered) : null),
    plan,
    answer: poolPlan === 'suggested' ? 'remove'
      : poolPlan === 'static' && live?.recovery === 'record' ? 'add-unlocked' : null,
  };
}
