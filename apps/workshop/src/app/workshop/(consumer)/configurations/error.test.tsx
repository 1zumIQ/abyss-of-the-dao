/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ConfigurationError from './error';

describe('ConfigurationError', () => {
  it('retries the route segment without offering a destructive page reload', async () => {
    const reset = vi.fn();
    const error = new Error('safe test error');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(<ConfigurationError error={error} reset={reset} />);

    fireEvent.click(screen.getByRole('button', { name: "Try again" }));

    expect(reset).toHaveBeenCalledOnce();
    expect(screen.queryByText(/重新选择角色卡|当前调整也会重置/u))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '刷新页面' }))
      .not.toBeInTheDocument();
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.any(String), error));
  });
});
