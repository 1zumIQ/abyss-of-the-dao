/** @vitest-environment jsdom */

import { LocaleProvider } from '@daoyuan/i18n/react';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopAccessGateState } from './WorkshopAccessGateState';

vi.mock('./WorkshopAccessGateRefreshBridge', () => ({
  WorkshopAccessGateRefreshBridge: () => null,
}));
vi.mock('@/modules/shell/ui/WorkshopLoginAction', () => ({
  WorkshopLoginAction: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
}));

describe('Workshop access gate', () => {
  const homeOrigin = 'https://daoyuan.example';

  it('offers account switching when Preview permits it without losing the return destination', () => {
    const returnTo = '/workshop/dashboard?tab=drafts';
    render(<WorkshopAccessGateState
      state="denied"
      returnTo={returnTo}
      homeOrigin={homeOrigin}
      allowAccountSwitch
    />);
    expect(screen.getByRole('button', { name: 'Switch Discord account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', returnTo);
  });

  it('offers sign-in and preserves the original destination for retry', () => {
    const returnTo = '/workshop/dashboard?tab=drafts';
    render(<WorkshopAccessGateState
      state="preparing"
      returnTo={returnTo}
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('heading', { name: /Sign in/u })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', returnTo);
    expect(screen.getByRole('link', { name: 'Return to home' }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it.each(['denied', 'unavailable'] as const)('offers retry without suggesting login when %s', (state) => {
    render(<WorkshopAccessGateState
      state={state}
      returnTo="https://untrusted.example/workshop"
      homeOrigin={homeOrigin}
    />);
    expect(screen.getByRole('heading', { name: /temporarily unavailable/u })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Discord/u })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/workshop');
  });

  it('renders the failure state and recovery actions in the active Chinese locale', () => {
    render(<LocaleProvider initialLocale="zh"><WorkshopAccessGateState
      state="unavailable"
      returnTo="/workshop"
      homeOrigin={homeOrigin}
    /></LocaleProvider>);
    expect(screen.getByRole('heading', { name: '工坊暂时不可用' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '重试' })).toHaveAttribute('href', '/workshop');
    expect(screen.getByRole('link', { name: '返回首页' }))
      .toHaveAttribute('href', `${homeOrigin}/`);
  });

  it('does not invent a same-origin home link when public origin configuration is invalid', () => {
    render(<WorkshopAccessGateState
      state="unavailable"
      returnTo="/workshop"
      homeOrigin={null}
    />);

    expect(screen.queryByRole('link', { name: 'Return to home' })).not.toBeInTheDocument();
  });
});
