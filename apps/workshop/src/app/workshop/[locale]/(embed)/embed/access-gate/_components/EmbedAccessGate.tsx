'use client';
import { LockKeyhole } from 'lucide-react';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';

import {
  AccessGateRefreshBridge,
  workshopAccessMessages as messages,
} from '@daoyuan/workshop-client/access-gate';
import {
  LoginAction,
} from '@daoyuan/workshop-client/shell/LoginAction';
import {
  normalizeWorkshopReturnTo,
  WorkshopBrowserAuthProvider,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

export type EmbedAccessGateProps = Readonly<{
  state: 'unauthenticated' | 'denied' | 'unavailable';
  returnTo: string;
  homeOrigin: string | null;
  allowAccountSwitch?: boolean;
}>;

export function EmbedAccessGate({
  state,
  returnTo,
  homeOrigin,
  allowAccountSwitch = false,
}: EmbedAccessGateProps) {
  const translateCopy = useTranslations(messages);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const accountDenied = state === 'denied' && allowAccountSwitch;
  const canonicalPath = new URL(
    safeReturnTo,
    'https://workshop.daoyuan.invalid',
  ).pathname;
  const content = state === 'unauthenticated'
    ? {
        title: translateCopy('entrySignInTitle'),
        description: translateCopy('entrySignInDescription'),
      }
    : state === 'denied'
      ? {
          title: translateCopy('deniedTitle'),
          description: translateCopy(accountDenied ? 'accountDeniedDescription' : 'deniedDescription'),
        }
      : {
          title: translateCopy('unavailableTitle'),
          description: translateCopy('unavailableDescription'),
        };

  return (
    <WorkshopBrowserAuthProvider>
      <AccessGateRefreshBridge />
      <EmbedStatus
        icon={<LockKeyhole strokeWidth={1.5} />}
        presentation="modal"
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <>
            {state === 'unauthenticated' || accountDenied ? (
              <LoginAction refreshOnLogin={false} returnTo={safeReturnTo}>
                {translateCopy(accountDenied ? 'switchAccount' : 'signIn')}
              </LoginAction>
            ) : null}
            <Button asChild variant="outline"><a href={safeReturnTo}>{translateCopy('retry')}</a></Button>
            {homeOrigin ? (
              <Button asChild variant="ghost">
                <a href={`${homeOrigin}/`} target="_blank" rel="noopener noreferrer">
                  {translateCopy('home')}
                </a>
              </Button>
            ) : null}
          </>
        )}
      />
    </WorkshopBrowserAuthProvider>
  );
}
