import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

/** Whether chat filters the card's directories now, apart from what saving the current plan does about it. */
export function useInjectionNotice({ card, poolPlan }: WorkshopPreviewContextValue['state']): Readonly<{
  live: string | null;
  plan: readonly string[];
  /** The other answer to what the plan includes: decline the injection, or accept a recovery declined before. */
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
  const unfiltered = live ? describeDirectoryInjection(live, locale, { besidePlan: true }) : null;
  return {
    live: unfiltered ?? (live && pending.length > 0 ? t('injection.live') : null),
    plan,
    answer: recovering || poolPlan === 'suggested' ? 'remove'
      : poolPlan === 'static' && live?.recovery === 'record' ? 'add-unlocked' : null,
  };
}
