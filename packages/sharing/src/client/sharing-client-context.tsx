'use client';

import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';
import {
  createContext,
  useContext,
  type ComponentPropsWithRef,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { CreateShare } from '@daoyuan/sharing/domain';

type SharingButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'destructive' | 'link';
  size?: 'default' | 'xs' | 'sm' | 'lg' | 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg';
  asChild?: boolean;
};

export type SharingClientDependencies = {
  ButtonComponent: ComponentType<SharingButtonProps>;
  createShare: CreateShare;
  /** Formats the copied Markdown link title with the App's site branding. */
  formatLinkTitle(title: string): string;
  showToast(input: { message: ReactNode; tone?: 'info' | 'success' | 'error'; duration?: number }): string | undefined;
};

function UnconfiguredButton({
  variant: _variant,
  size: _size,
  asChild: _asChild,
  ...props
}: SharingButtonProps) {
  return <button {...props} />;
}

const unconfiguredDependencies: SharingClientDependencies = {
  ButtonComponent: UnconfiguredButton,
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
