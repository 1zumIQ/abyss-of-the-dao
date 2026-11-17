// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { StatePanel } from './state-panel';

afterEach(cleanup);

function renderPanel() {
  render(
    <StatePanel
      icon={<svg role="img" aria-label="Warning" />}
      title="Workshop is temporarily unavailable"
      description="The page did not finish loading."
      action={<button type="button">Try again</button>}
      details={<p>Diagnostics</p>}
    />,
  );
}

describe('state panel', () => {
  it('places the message and actions before the diagnostics', () => {
    renderPanel();

    const heading = screen.getByRole('heading', { level: 1, name: 'Workshop is temporarily unavailable' });
    const action = screen.getByRole('button', { name: 'Try again' });
    const details = screen.getByText('Diagnostics');
    expect(heading.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(action.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps its icon out of the accessibility tree', () => {
    renderPanel();

    expect(screen.queryByRole('img', { name: 'Warning' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Warning', hidden: true })).toBeInTheDocument();
  });
});
