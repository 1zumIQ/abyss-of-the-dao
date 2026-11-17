'use client';
import { LockKeyhole } from 'lucide-react';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { WORKSHOP_OPENING_PRESETS_EMBED_PATH } from '@daoyuan/content/workshop-identity';
import { OpeningDirectoryBridge } from '@daoyuan/registry/ui/client/OpeningDirectoryBridge';

import {
  AccessGateRefreshBridge,
  workshopAccessMessages as messages,
} from '@daoyuan/workshop-governance/access/ui';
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
  const openingDirectory = canonicalPath === WORKSHOP_OPENING_PRESETS_EMBED_PATH;
  const content = state === 'unauthenticated'
    ? {
        title: translateCopy(openingDirectory ? 'openingSignInTitle' : 'entrySignInTitle'),
        description: openingDirectory
          ? translateCopy('openingSignInDescription')
          : translateCopy('entrySignInDescription'),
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
      {openingDirectory && <OpeningDirectoryBridge accessError={state === 'denied' ? 'forbidden' : state} />}
      <EmbedStatus
        icon={<LockKeyhole strokeWidth={1.5} />}
        presentation={openingDirectory ? 'page' : 'modal'}
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <>
            {state === 'unauthenticated' || accountDenied ? (
              <LoginAction returnTo={safeReturnTo}>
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
