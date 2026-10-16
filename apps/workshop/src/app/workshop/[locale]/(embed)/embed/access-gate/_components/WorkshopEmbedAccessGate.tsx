'use client';
import { LockKeyhole } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { OpeningDirectoryBridge } from '@/modules/registry/ui/client/OpeningDirectoryBridge';

import {
  WorkshopAccessGateRefreshBridge,
  workshopAccessMessages as messages,
} from '@/modules/access/ui';
import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';
import {
  WorkshopLoginAction,
} from '@/modules/shell/ui/WorkshopLoginAction';
import {
  normalizeWorkshopReturnTo,
  WorkshopBrowserAuthProvider,
} from '@/modules/shell/ui/useWorkshopBrowserAuth';

export type WorkshopEmbedAccessGateProps = Readonly<{
  state: 'unauthenticated' | 'denied' | 'unavailable';
  returnTo: string;
  homeOrigin: string | null;
  allowAccountSwitch?: boolean;
}>;

export function WorkshopEmbedAccessGate({
  state,
  returnTo,
  homeOrigin,
  allowAccountSwitch = false,
}: WorkshopEmbedAccessGateProps) {
  const translateCopy = useTranslations(messages);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const accountDenied = state === 'denied' && allowAccountSwitch;
  const canonicalPath = new URL(
    safeReturnTo,
    'https://workshop.daoyuan.invalid',
  ).pathname;
  const openingDirectory = canonicalPath === '/workshop/embed/opening-presets';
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
      <WorkshopAccessGateRefreshBridge />
      {openingDirectory && <OpeningDirectoryBridge accessError={state === 'denied' ? 'forbidden' : state} />}
      <WorkshopEmbedStatus
        icon={<LockKeyhole strokeWidth={1.5} />}
        presentation={openingDirectory ? 'page' : 'modal'}
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-access-actions">
            {state === 'unauthenticated' || accountDenied ? (
              <WorkshopLoginAction
                className="c-button"
                returnTo={safeReturnTo}
              >
                {translateCopy(accountDenied ? 'switchAccount' : 'signIn')}
              </WorkshopLoginAction>
            ) : null}
            <a className="c-button c-button--outline" href={safeReturnTo}>{translateCopy('retry')}</a>
            {homeOrigin ? (
              <a className="c-button c-button--ghost" href={`${homeOrigin}/`} target="_blank" rel="noopener noreferrer">
                {translateCopy('home')}
              </a>
            ) : null}
          </div>
        )}
      />
    </WorkshopBrowserAuthProvider>
  );
}
