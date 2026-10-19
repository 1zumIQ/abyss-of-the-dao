'use client';
import { LockKeyhole } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/access/ui/messages';
import { StatePanel } from '@/modules/shell/static-ui';
import { WorkshopLoginAction } from '@/modules/shell/ui/WorkshopLoginAction';
import { normalizeWorkshopReturnTo } from '@/modules/shell/ui/useWorkshopBrowserAuth';

import { WorkshopAccessGateRefreshBridge } from './WorkshopAccessGateRefreshBridge';

export type WorkshopAccessGateStateProps = Readonly<{
  state: 'preparing' | 'denied' | 'unavailable';
  returnTo: string;
  homeOrigin: string | null;
  allowAccountSwitch?: boolean;
}>;

export function WorkshopAccessGateState({
  state,
  returnTo,
  homeOrigin,
  allowAccountSwitch = false,
}: WorkshopAccessGateStateProps) {
  const translateCopy = useTranslations(messages);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const accountDenied = state === 'denied' && allowAccountSwitch;
  const content = state === 'preparing'
    ? {
      title: translateCopy('signInTitle'),
      description: translateCopy('signInDescription'),
    }
    : {
      title: translateCopy(state === 'denied' ? 'deniedTitle' : 'unavailableTitle'),
      description: translateCopy(accountDenied ? 'accountDeniedDescription'
        : state === 'denied' ? 'deniedDescription' : 'unavailableDescription'),
    };

  return (
    <>
      <WorkshopAccessGateRefreshBridge />
      <StatePanel
        className="c-workshop-access-state"
        icon={<LockKeyhole strokeWidth={1.5} />}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-access-actions">
            {state === 'preparing' || accountDenied ? (
              <WorkshopLoginAction className="c-button" returnTo={safeReturnTo}>
                {translateCopy(accountDenied ? 'switchAccount' : 'signIn')}
              </WorkshopLoginAction>
            ) : null}
            <a className="c-button c-button--outline" href={safeReturnTo}>{translateCopy('retry')}</a>
            {homeOrigin ? (
              <a className="c-button c-button--ghost" href={`${homeOrigin}/`}>
                {translateCopy('home')}
              </a>
            ) : null}
          </div>
        )}
      />
    </>
  );
}
