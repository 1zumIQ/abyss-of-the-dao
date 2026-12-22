'use client';

import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';
import type { CreateShare } from '@daoyuan/sharing/domain';

export type SharingClientDependencies = {
  createShare: CreateShare;
  /** Formats the copied Markdown link title with the App's site branding. */
  formatLinkTitle(title: string): string;
  showToast(input: { message: ReactNode; tone?: 'info' | 'success' | 'error'; duration?: number }): string | undefined;
};

const unconfiguredDependencies: SharingClientDependencies = {
  createShare: () => runPromise(Effect.fail(new Error('Sharing client dependencies are unavailable'))),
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

export function useSharingClient(): SharingClientDependencies {
  return useContext(SharingClientContext);
}
