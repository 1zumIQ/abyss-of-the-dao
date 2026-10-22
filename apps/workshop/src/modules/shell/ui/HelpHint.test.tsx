/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { HelpHint } from './HelpHint';

describe('HelpHint', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('keeps help on demand and supports keyboard dismissal', async () => {
    render(
      <HelpHint label="Version">
        Use a three-part version number without a prefix.
      </HelpHint>,
    );

    const trigger = screen.getByRole('button', { name: 'View help for Version' });
    expect(screen.queryByText('Use a three-part version number without a prefix.'))
      .not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Help for Version' }))
      .toHaveTextContent('Use a three-part version number without a prefix.');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByText('Use a three-part version number without a prefix.'))
        .not.toBeInTheDocument();
    });
  });
});
