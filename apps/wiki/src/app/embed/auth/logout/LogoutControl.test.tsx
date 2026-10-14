import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogoutControl } from './LogoutControl';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';

const logout = vi.fn<() => Promise<boolean>>();

vi.mock('@/modules/auth/client/AuthProvider', () => ({
  useAuth: () => ({ logout }),
}));

function SelectChinese() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>Chinese</button>;
}

afterEach(() => {
  act(() => setClientLocale('en'));
});

describe('LogoutControl', () => {
  beforeEach(() => {
    logout.mockReset();
  });

  it('confirms successful cookie clearing and prevents duplicate logout', async () => {
    logout.mockResolvedValue(true);
    const user = userEvent.setup();
    render(<LogoutControl />);

    await user.click(screen.getByRole('button', { name: 'Sign out of this account' }));

    expect(logout).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Sign-in cookie cleared' })).toBeDisabled();
  });

  it('updates the logout action and retry state when the locale changes', async () => {
    logout.mockResolvedValue(false);
    const user = userEvent.setup();
    render(<LocaleProvider><SelectChinese /><LogoutControl /></LocaleProvider>);

    expect(screen.getByRole('button', { name: 'Sign out of this account' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Chinese' }));
    await user.click(screen.getByRole('button', { name: '退出当前账号' }));

    expect(logout).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '退出失败，点击重试' })).toBeEnabled();
  });

  it('allows retry after a failed logout', async () => {
    logout.mockResolvedValue(false);
    const user = userEvent.setup();
    render(<LogoutControl />);

    await user.click(screen.getByRole('button', { name: 'Sign out of this account' }));

    expect(screen.getByRole('button', { name: 'Sign-out failed. Retry' })).toBeEnabled();
  });
});
