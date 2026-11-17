/** @vitest-environment jsdom */

import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessGateState } from './AccessGateState';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, locale: Locale = 'en') => translate(messages, locale, key);

const auth = vi.hoisted(() => ({
  refresh: vi.fn(),
  emit: undefined as ((session: { sessionKey: string } | undefined) => void) | undefined,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: auth.refresh }) }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth')>()),
  useWorkshopBrowserAuth: () => ({
    facade: {
      getSnapshot: () => ({ session: undefined }),
      subscribeSessionChanges: (listener: NonNullable<typeof auth.emit>) => {
        auth.emit = listener;
        return () => { auth.emit = undefined; };
      },
    },
  }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
}));

beforeEach(() => {
  auth.refresh.mockReset();
});

describe('Workshop access gate', () => {
  const homeOrigin = 'https://daoyuan.example';
  const returnTo = '/workshop/dashboard?tab=drafts';

  it('offers account switching when Preview permits it without losing the return destination', () => {
    render(<AccessGateState
      state="denied"
      returnTo={returnTo}
      homeOrigin={homeOrigin}
      allowAccountSwitch
    />);
    expect(screen.getByRole('button', { name: t('switchAccount') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', returnTo);
  });

  it('offers sign-in and preserves the original destination for retry', () => {
    render(<AccessGateState
      state="preparing"
      returnTo={returnTo}
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('heading', { name: t('signInTitle') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('signIn') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', returnTo);
    expect(screen.getByRole('link', { name: t('home') }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it.each([
    ['denied', 'deniedTitle'],
    ['unavailable', 'unavailableTitle'],
  ] as const)('offers retry without suggesting login when %s', (state, title) => {
    render(<AccessGateState
      state={state}
      returnTo="https://untrusted.example/workshop"
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('heading', { name: t(title) })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('signIn') })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry') })).toHaveAttribute('href', '/workshop');
  });

  it('renders the failure state and recovery actions in the active Chinese locale', () => {
    render(<LocaleProvider initialLocale="zh"><AccessGateState
      state="unavailable"
      returnTo="/workshop"
      homeOrigin={homeOrigin}
    /></LocaleProvider>);
    expect(screen.getByRole('heading', { name: t('unavailableTitle', 'zh') })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('retry', 'zh') })).toHaveAttribute('href', '/workshop');
    expect(screen.getByRole('link', { name: t('home', 'zh') }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it('does not invent a same-origin home link when public origin configuration is invalid', () => {
    render(<AccessGateState
      state="unavailable"
      returnTo="/workshop"
      homeOrigin={null}
    />);

    expect(screen.queryByRole('link', { name: t('home') })).not.toBeInTheDocument();
  });

  it('reloads the gate once a sign-in completes in this browser', () => {
    render(<AccessGateState state="preparing" returnTo={returnTo} homeOrigin={homeOrigin} />);

    act(() => auth.emit?.({ sessionKey: 'signed-in-session-key' }));

    expect(auth.refresh).toHaveBeenCalledOnce();
  });
});
