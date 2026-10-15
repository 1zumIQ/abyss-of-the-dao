/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WorkshopTavernConnectionBadge } from './WorkshopTavernConnectionBadge';

describe('WorkshopTavernConnectionBadge', () => {
  it('renders only the supplied connection status', () => {
    const view = render(
      <WorkshopTavernConnectionBadge status="unavailable" />,
    );
    expect(view.container).toBeEmptyDOMElement();

    for (const status of ['connecting', 'ready', 'failed', 'invalidated'] as const) {
      view.rerender(<WorkshopTavernConnectionBadge status={status} />);
      expect(screen.getByText(/\S/u)).toBeVisible();
    }
    view.rerender(<WorkshopTavernConnectionBadge status="unavailable" />);
    expect(view.container).toBeEmptyDOMElement();
  });
});
