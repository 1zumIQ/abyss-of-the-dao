'use client';
import { LockKeyhole } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { messages } from '@/modules/access/ui/messages';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { LoginAction } from '@daoyuan/workshop-client/shell/LoginAction';
import { normalizeWorkshopReturnTo } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { AccessGateRefreshBridge } from './AccessGateRefreshBridge';

export type AccessGateStateProps = Readonly<{
  state: 'preparing' | 'denied' | 'unavailable';
  returnTo: string;
  homeOrigin: string | null;
  allowAccountSwitch?: boolean;
}>;

export function AccessGateState({
  state,
  returnTo,
  homeOrigin,
  allowAccountSwitch = false,
}: AccessGateStateProps) {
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
      <AccessGateRefreshBridge />
      <StatePanel
        className="c-workshop-access-state"
        icon={<LockKeyhole strokeWidth={1.5} />}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-access-actions">
            {state === 'preparing' || accountDenied ? (
              <LoginAction returnTo={safeReturnTo}>
                {translateCopy(accountDenied ? 'switchAccount' : 'signIn')}
              </LoginAction>
            ) : null}
            <Button asChild variant="outline"><a href={safeReturnTo}>{translateCopy('retry')}</a></Button>
            {homeOrigin ? (
              <Button asChild variant="ghost">
                <a href={`${homeOrigin}/`}>
                  {translateCopy('home')}
                </a>
              </Button>
            ) : null}
          </div>
        )}
      />
    </>
  );
}
