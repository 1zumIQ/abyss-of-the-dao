import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LogoutControl } from './LogoutControl';

const logout = vi.fn<() => Promise<boolean>>();

vi.mock('@/modules/auth/client/AuthProvider', () => ({
  useAuth: () => ({ logout }),
}));

describe('LogoutControl', () => {
  beforeEach(() => {
    logout.mockReset();
  });

  it('confirms successful cookie clearing and prevents duplicate logout', async () => {
    logout.mockResolvedValue(true);
    const user = userEvent.setup();
    render(<LogoutControl />);

    await user.click(screen.getByRole('button', { name: '清除登录 Cookie / 退出' }));

    expect(logout).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '已清除登录 Cookie' })).toBeDisabled();
  });

  it('allows retry after a failed logout', async () => {
    logout.mockResolvedValue(false);
    const user = userEvent.setup();
    render(<LogoutControl />);

    await user.click(screen.getByRole('button', { name: '清除登录 Cookie / 退出' }));

    expect(screen.getByRole('button', { name: '退出失败，点击重试' })).toBeEnabled();
  });
});
