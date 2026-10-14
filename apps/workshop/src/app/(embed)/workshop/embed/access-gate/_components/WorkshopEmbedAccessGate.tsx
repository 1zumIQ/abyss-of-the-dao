'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { OpeningDirectoryBridge } from '@/modules/registry/ui/client/OpeningDirectoryBridge';

import {
  WorkshopAccessGateRefreshBridge,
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
}>;

export function WorkshopEmbedAccessGate({
  state,
  returnTo,
}: WorkshopEmbedAccessGateProps) {
  const translateCopy = useTranslations(messages);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const canonicalPath = new URL(
    safeReturnTo,
    'https://workshop.daoyuan.invalid',
  ).pathname;
  const openingDirectory = canonicalPath === '/workshop/embed/opening-presets';
  const content = state === 'unauthenticated'
    ? {
        title: openingDirectory ? translateCopy("workshopembedaccessgate.signInToBrowseOpeningPresets") : translateCopy("workshopembedaccessgate.signInToViewWorkshopEntries"),
        description: openingDirectory
          ? translateCopy("workshopembedaccessgate.signInToWorkshopWithDiscordToSelectA")
          : translateCopy("workshopembedaccessgate.signInToWorkshopInThisWindowToContinue"),
        loginLabel: translateCopy("workshopembedaccessgate.signInWithDiscord"),
      }
    : state === 'denied'
      ? {
          title: translateCopy("workshopembedaccessgate.thisAccountDoesNotHaveWorkshopAccess"),
          description: translateCopy("workshopembedaccessgate.switchToADiscordAccountOnTheTestAccess"),
          loginLabel: translateCopy("workshopembedaccessgate.switchDiscordAccount"),
        }
      : {
          title: translateCopy("workshopembedaccessgate.workshopAccessCouldNotBeConfirmed"),
          description: translateCopy("workshopembedaccessgate.theWorkshopAccessServiceIsTemporarilyUnavailableTryAgain"),
          loginLabel: null,
        };

  return (
    <WorkshopBrowserAuthProvider>
      <WorkshopAccessGateRefreshBridge />
      {openingDirectory && <OpeningDirectoryBridge accessError={state === 'denied' ? 'forbidden' : state} />}
      <WorkshopEmbedStatus
        presentation={openingDirectory ? 'page' : 'modal'}
        canonicalPath={canonicalPath}
        title={content.title}
        description={content.description}
        action={(
          <div className="c-workshop-embed-status__auth">
            {content.loginLabel === null
              ? (
                  <a
                    className="c-settings-account__action c-settings-account__action--primary"
                    href={safeReturnTo}
                  >
                    {translateCopy("workshopembedaccessgate.tryAgain")}</a>
                )
              : (
                  <WorkshopLoginAction
                    className="c-settings-account__action c-settings-account__action--primary"
                    returnTo={safeReturnTo}
                  >
                    {content.loginLabel}
                  </WorkshopLoginAction>
                )}
          </div>
        )}
      />
    </WorkshopBrowserAuthProvider>
  );
}
