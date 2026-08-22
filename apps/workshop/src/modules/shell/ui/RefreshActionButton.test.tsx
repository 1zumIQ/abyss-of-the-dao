/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RefreshActionButton } from './RefreshActionButton';

describe('RefreshActionButton', () => {
  it('gives an icon-only refresh action a visible tooltip and accessible name', () => {
    const onClick = vi.fn();
    render(
      <RefreshActionButton
        label="重新读取最新状态"
        onClick={onClick}
      />,
    );

    const button = screen.getByRole('button', { name: '重新读取最新状态' });
    expect(button).toHaveAttribute('title', '重新读取最新状态');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('announces and disables a pending labeled refresh action', () => {
    const onClick = vi.fn();
    render(
      <RefreshActionButton
        label="重新读取条目"
        onClick={onClick}
        pending
        pendingLabel="正在重新读取条目"
        presentation="label"
      />,
    );

    const button = screen.getByRole('button', { name: '正在重新读取条目' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
