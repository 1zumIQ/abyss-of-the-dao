/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  WorkshopTavernConnectionBadge,
  workshopTavernConnectionLabel,
} from './WorkshopTavernConnectionBadge';

describe('workshopTavernConnectionLabel', () => {
  it('hides the badge when there is no active Tavern connection', () => {
    expect(workshopTavernConnectionLabel('unavailable')).toBeNull();
  });

  it('labels each Tavern-bridge lifecycle so users see the connection state', () => {
    expect(workshopTavernConnectionLabel('connecting'))
      .toEqual({ label: "Connecting to Tavern", variant: 'outline' });
    expect(workshopTavernConnectionLabel('ready'))
      .toEqual({ label: "Tavern connected", variant: 'secondary' });
    expect(workshopTavernConnectionLabel('failed'))
      .toEqual({ label: "Tavern connection failed", variant: 'destructive' });
    expect(workshopTavernConnectionLabel('invalidated'))
      .toEqual({ label: "Tavern connection expired", variant: 'destructive' });
  });
});

describe('WorkshopTavernConnectionBadge', () => {
  it('renders only the supplied connection status', () => {
    const view = render(
      <WorkshopTavernConnectionBadge status="unavailable" />,
    );
    expect(view.container).toBeEmptyDOMElement();

    view.rerender(<WorkshopTavernConnectionBadge status="connecting" />);
    expect(screen.getByText("Connecting to Tavern")).toBeInTheDocument();

    view.rerender(<WorkshopTavernConnectionBadge status="ready" />);
    expect(screen.getByText("Tavern connected")).toBeInTheDocument();

    view.rerender(<WorkshopTavernConnectionBadge status="failed" />);
    expect(screen.getByText("Tavern connection failed")).toBeInTheDocument();

    view.rerender(<WorkshopTavernConnectionBadge status="invalidated" />);
    expect(screen.getByText("Tavern connection expired")).toBeInTheDocument();
  });
});
