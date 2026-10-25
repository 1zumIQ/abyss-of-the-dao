/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { RefreshActionButton } from './refresh-action-button';

describe('RefreshActionButton', () => {
  it('gives an icon-only refresh action a visible tooltip and accessible name', () => {
    const onClick = vi.fn();
    render(
      <RefreshActionButton
        label="Reload latest state"
        onClick={onClick}
      />,
    );

    const button = screen.getByRole('button', { name: "Reload latest state" });
    expect(button).toHaveAttribute('title', "Reload latest state");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('announces and disables a pending labeled refresh action', () => {
    const onClick = vi.fn();
    render(
      <RefreshActionButton
        label="Read entries again"
        onClick={onClick}
        pending
        pendingLabel="Reading entries again"
        presentation="label"
      />,
    );

    const button = screen.getByRole('button', { name: 'Reading entries again' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
