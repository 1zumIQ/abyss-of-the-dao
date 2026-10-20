// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { StatePanel } from './state-panel';

afterEach(cleanup);

describe('state panel', () => {
  it('places the message and actions before the diagnostics', () => {
    render(
      <StatePanel
        icon={<svg data-testid="icon" />}
        title="Workshop is temporarily unavailable"
        description="The page did not finish loading."
        action={<button type="button">Try again</button>}
        details={<p>Diagnostics</p>}
      />,
    );

    const heading = screen.getByRole('heading', { level: 1, name: 'Workshop is temporarily unavailable' });
    const action = screen.getByRole('button', { name: 'Try again' });
    const details = screen.getByText('Diagnostics');
    expect(heading.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(action.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('icon').parentElement?.getAttribute('aria-hidden')).toBe('true');
  });
});
