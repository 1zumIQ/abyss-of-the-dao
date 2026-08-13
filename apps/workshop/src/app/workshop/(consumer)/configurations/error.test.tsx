/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ConfigurationError from './error';

describe('ConfigurationError', () => {
  it('retries the route segment without offering a destructive page reload', () => {
    const reset = vi.fn();

    render(<ConfigurationError error={new Error('safe test error')} reset={reset} />);

    fireEvent.click(screen.getByRole('button', { name: '重新尝试' }));

    expect(reset).toHaveBeenCalledOnce();
    expect(screen.queryByText(/重新选择角色卡|当前调整也会重置/u))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '刷新页面' }))
      .not.toBeInTheDocument();
  });
});
