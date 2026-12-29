'use client';

import * as Effect from 'effect/Effect';

import { useWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import { reportDefect } from '@daoyuan/effect-kit/defect';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import { WORKSHOP_SHARES_VISIBILITY_PATH, type CreateShare } from '@daoyuan/sharing/domain';

export type SharingClientDependencies = {
  createShare: CreateShare;
  /** The app's own admission rule, such as a signed-in Workshop session. */
  workshopShareEligible: boolean;
  /** Reports why no link was made; a failure the server recorded is not sent again. */
  reportFailure(error: unknown): void;
  /** Formats the copied Markdown link title with the App's site branding. */
  formatLinkTitle(title: string): string;
  showToast(input: { message: ReactNode; tone?: 'info' | 'success' | 'error'; duration?: number }): string | undefined;
};

const unconfiguredDependencies: SharingClientDependencies = {
  createShare: () => runPromise(Effect.fail(new Error('Sharing client dependencies are unavailable'))),
  workshopShareEligible: false,
  reportFailure: reportDefect,
  formatLinkTitle(title) {
    return title;
  },
  showToast() {
    return undefined;
  },
};

const SharingClientContext = createContext<SharingClientDependencies>(unconfiguredDependencies);

export function SharingClientProvider({
  children,
  dependencies,
}: {
  children: ReactNode;
  dependencies: SharingClientDependencies;
}) {
  return (
    <SharingClientContext.Provider value={dependencies}>
      {children}
    </SharingClientContext.Provider>
  );
}

/** Only a shareable Workshop subject needs the probe. The dialog and excerpt controls share its SWR key. */
export function useSharingClient(workshopSubject: boolean) {
  const client = useContext(SharingClientContext);
  const writesWorkshopShares = useWikiVisibility(
    workshopSubject && client.workshopShareEligible ? WORKSHOP_SHARES_VISIBILITY_PATH : null,
  );
  return { ...client, writesWorkshopShares };
}
