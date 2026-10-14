'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/access/ui/messages';
import { StatePanel } from '@/modules/shell/ui';

import { WorkshopAccessGateRefreshBridge } from './WorkshopAccessGateRefreshBridge';

export type WorkshopAccessGateStateProps = Readonly<{
  state: 'preparing' | 'denied';
}>;

export function WorkshopAccessGateState({
  state,
}: WorkshopAccessGateStateProps) {
  const translateCopy = useTranslations(messages);
  const content = state === 'preparing'
    ? {
      title: translateCopy("workshopaccessgatestate.daoyuanWorkshopIsGettingReady"),
      description: translateCopy("workshopaccessgatestate.accessIsLimitedToTestAccountsDuringTestingSign"),
    }
    : {
      title: translateCopy("workshopaccessgatestate.thisAccountDoesNotHaveAccess"),
      description: translateCopy("workshopaccessgatestate.thisDiscordAccountIsNotOnTheTestAccess"),
    };

  return (
    <>
      <WorkshopAccessGateRefreshBridge />
      <StatePanel
        title={content.title}
        description={content.description}
      />
    </>
  );
}
