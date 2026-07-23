import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
} from '@daoyuan/catalog/embed/protocol';
import { describe, expect, it } from 'vitest';

import { createWorkshopTavernBridgeClient } from './tavern-bridge';

type WindowListener = (event: MessageEvent<unknown> | PageTransitionEvent) => void;

function createWindowHarness() {
  const parent = {} as Window;
  const listeners = new Map<string, Set<WindowListener>>();
  const target = {
    location: { href: 'https://workshop.example/workshop/configurations' },
    parent,
    addEventListener(type: string, listener: WindowListener) {
      const values = listeners.get(type) ?? new Set();
      values.add(listener);
      listeners.set(type, values);
    },
    removeEventListener(type: string, listener: WindowListener) {
      listeners.get(type)?.delete(listener);
    },
  };
  return {
    parent,
    target: target as unknown as Window,
    dispatch(type: string, event: MessageEvent<unknown> | PageTransitionEvent) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';

function waitForBridgeStatus(
  bridge: ReturnType<typeof createWorkshopTavernBridgeClient>,
  status: ReturnType<typeof bridge.getSnapshot>['status'],
): Promise<void> {
  if (bridge.getSnapshot().status === status) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = bridge.subscribe(() => {
      if (bridge.getSnapshot().status !== status) return;
      unsubscribe();
      resolve();
    });
  });
}

function ready(actionId = 'connect_0123456789') {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'ready',
    actionId,
    releaseId: 'release-1',
    generation: 1,
    capabilities: {
      captureSnapshot: true,
      prepareApply: true,
      applyPrepared: true,
      transferableArtifacts: true,
    },
  });
}

function snapshot(actionId: string) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'snapshot',
    actionId,
    snapshot: {
      snapshotId: 'snapshot_0123456789',
      cardName: '桃幽',
      installation: null,
      worldbookEntries: [],
      regexes: [],
      diagnostics: [],
    },
  });
}

describe('Workshop Tavern iframe bridge', () => {
  it('binds the exact parent source/origin and captures through the transferred port', async () => {
    const harness = createWindowHarness();
    const actions = [
      'handshake_0123456789',
      'capture_0123456789',
    ];
    const bridge = createWorkshopTavernBridgeClient({
      targetWindow: harness.target,
      createActionId: () => actions.shift()!,
    });
    const disconnect = bridge.connect();
    const channel = new MessageChannel();
    const hostMessages: unknown[] = [];
    channel.port2.addEventListener('message', (event) => {
      hostMessages.push(event.data);
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
      } else if (decoded.data.type === 'capture-snapshot') {
        channel.port2.postMessage(snapshot(decoded.data.actionId));
      }
    });
    channel.port2.start();

    harness.dispatch('message', {
      source: harness.parent,
      origin: 'https://tavern.example',
      ports: [channel.port1],
      data: ready(),
    } as unknown as MessageEvent<unknown>);

    await waitForBridgeStatus(bridge, 'ready');
    expect(bridge.getSnapshot()).toEqual({
      status: 'ready',
      releaseId: 'release-1',
      generation: 1,
    });
    await expect(bridge.captureSnapshot()).resolves.toMatchObject({
      snapshotId: 'snapshot_0123456789',
      cardName: '桃幽',
    });
    expect(hostMessages).toHaveLength(2);
    disconnect();
    channel.port2.close();
  });

  it('ignores wrong sources, null origins, missing ports, and future envelopes', () => {
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({
      targetWindow: harness.target,
    });
    const disconnect = bridge.connect();

    for (const event of [
      { source: {}, origin: 'https://tavern.example', ports: [new MessageChannel().port1], data: ready() },
      { source: harness.parent, origin: 'null', ports: [new MessageChannel().port1], data: ready() },
      { source: harness.parent, origin: 'https://tavern.example', ports: [], data: ready() },
      {
        source: harness.parent,
        origin: 'https://tavern.example',
        ports: [new MessageChannel().port1],
        data: { ...ready(), schemaVersion: 2 },
      },
    ]) {
      harness.dispatch('message', event as unknown as MessageEvent<unknown>);
    }

    expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
    disconnect();
  });
});
