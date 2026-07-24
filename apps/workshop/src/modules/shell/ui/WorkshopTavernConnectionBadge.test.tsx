/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopTavernBridgeState } from '@/modules/local-preview/client';

import {
  WorkshopTavernConnectionBadge,
  workshopTavernConnectionLabel,
} from './WorkshopTavernConnectionBadge';

const testState = vi.hoisted(() => ({
  bridge: null as {
    subscribe: () => () => void;
    getSnapshot: () => WorkshopTavernBridgeState;
    getServerSnapshot: () => WorkshopTavernBridgeState;
  } | null,
}));

vi.mock('@/modules/local-preview/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/local-preview/client')
  >();
  return {
    ...actual,
    useWorkshopRuntimeEnvironment: () => {
      if (!testState.bridge) throw new Error('Missing bridge fixture');
      const tavern = testState.bridge.getSnapshot();
      return {
        surface: tavern.status === 'unavailable' ? 'independent' : 'embed',
        tavern,
      };
    },
  };
});

function setBridge(state: WorkshopTavernBridgeState): void {
  testState.bridge = {
    subscribe: () => () => undefined,
    getSnapshot: () => state,
    getServerSnapshot: () => state,
  };
}

describe('workshopTavernConnectionLabel', () => {
  it('hides the badge when there is no Tavern parent (independent site)', () => {
    expect(workshopTavernConnectionLabel('unavailable')).toBeNull();
  });

  it('labels each Tavern-bridge lifecycle so users see the connection state', () => {
    expect(workshopTavernConnectionLabel('connecting'))
      .toEqual({ label: '连接 Tavern 中', variant: 'outline' });
    expect(workshopTavernConnectionLabel('ready'))
      .toEqual({ label: 'Tavern 已连接', variant: 'secondary' });
    expect(workshopTavernConnectionLabel('invalidated'))
      .toEqual({ label: 'Tavern 已失效', variant: 'destructive' });
  });
});

describe('WorkshopTavernConnectionBadge', () => {
  beforeEach(() => {
    testState.bridge = null;
  });

  it('renders nothing on the canonical Workshop deployment', () => {
    setBridge({ status: 'unavailable' });
    const { container } = render(<WorkshopTavernConnectionBadge />);
    expect(container).toBeEmptyDOMElement();
  });

  it('advertises a live Tavern connection while the controller is still opening the channel', () => {
    setBridge({ status: 'connecting' });
    render(<WorkshopTavernConnectionBadge />);
    const badge = screen.getByText('连接 Tavern 中');
    expect(badge).toBeInTheDocument();
    expect(badge.closest('[data-state]')).toHaveAttribute(
      'data-state',
      'connecting',
    );
  });

  it('flips the badge to a positive verdict once the bridge is ready', () => {
    setBridge({ status: 'ready', releaseId: 'release-1', generation: 1 });
    render(<WorkshopTavernConnectionBadge />);
    const badge = screen.getByText('Tavern 已连接');
    expect(badge.closest('[data-state]')).toHaveAttribute(
      'data-state',
      'ready',
    );
  });

  it('warns about an invalidated session so users know to reload the host window', () => {
    setBridge({ status: 'invalidated', reason: 'closed' });
    render(<WorkshopTavernConnectionBadge />);
    expect(screen.getByText('Tavern 已失效'))
      .toBeInTheDocument();
  });
});
