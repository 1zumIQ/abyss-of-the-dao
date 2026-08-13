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
      .toEqual({ label: '连接 Tavern 中', variant: 'outline' });
    expect(workshopTavernConnectionLabel('ready'))
      .toEqual({ label: 'Tavern 已连接', variant: 'secondary' });
    expect(workshopTavernConnectionLabel('failed'))
      .toEqual({ label: 'Tavern 连接失败', variant: 'destructive' });
    expect(workshopTavernConnectionLabel('invalidated'))
      .toEqual({ label: 'Tavern 已失效', variant: 'destructive' });
  });
});

describe('WorkshopTavernConnectionBadge', () => {
  it('renders only the supplied connection status', () => {
    const view = render(
      <WorkshopTavernConnectionBadge status="unavailable" />,
    );
    expect(view.container).toBeEmptyDOMElement();

    view.rerender(<WorkshopTavernConnectionBadge status="connecting" />);
    expect(screen.getByText('连接 Tavern 中').closest('[data-state]'))
      .toHaveAttribute('data-state', 'connecting');

    view.rerender(<WorkshopTavernConnectionBadge status="ready" />);
    expect(screen.getByText('Tavern 已连接').closest('[data-state]'))
      .toHaveAttribute('data-state', 'ready');

    view.rerender(<WorkshopTavernConnectionBadge status="failed" />);
    expect(screen.getByText('Tavern 连接失败').closest('[data-state]'))
      .toHaveAttribute('data-state', 'failed');

    view.rerender(<WorkshopTavernConnectionBadge status="invalidated" />);
    expect(screen.getByText('Tavern 已失效').closest('[data-state]'))
      .toHaveAttribute('data-state', 'invalidated');
  });
});
