import { emptyTavernSnapshot } from '../../../testing/tavern-snapshot';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
  WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernConnectionRequestCodec,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';
import { encodeWorkshopTavernSnapshotBytesV1 } from '@daoyuan/domain/tavern/testing/snapshot-writers';
import {
  WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
  workshopTavernReportingMessageCodec,
} from '@daoyuan/domain/tavern/reporting';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { runnerTimers } from '@daoyuan/effect-kit/timers';

import {
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import {
  activateBrowserWorkshopTavernBridgeForDocument,
  createWorkshopTavernBridgeClient,
  getBrowserWorkshopTavernBridgeClient,
} from './tavern-bridge';
import {
  WorkshopTavernSessionTerminatedError,
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
} from './errors';

let currentClock: TestRunner | undefined;

/** The current test's virtual clock; bridges made by these tests run their deadlines on it. */
function clock(): TestRunner {
  if (currentClock === undefined) throw new Error('The test clock exists only while a test runs');
  return currentClock;
}

beforeEach(() => {
  currentClock = makeTestRunner();
});

afterEach(async () => {
  await currentClock?.dispose();
  currentClock = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type WindowEvent = MessageEvent<unknown> | PageTransitionEvent | KeyboardEvent;
type WindowListener = (event: WindowEvent) => void;

function createWindowHarness() {
  const parent = { postMessage: vi.fn() } as unknown as Window;
  const listeners = new Map<string, Set<WindowListener>>();
  const stored = new Map<string, string>();
  const target = {
    location: { href: 'https://workshop.example/workshop/configurations' },
    parent,
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => { stored.set(key, value); },
      removeItem: (key: string) => { stored.delete(key); },
    },
    addEventListener(type: string, listener: WindowListener) {
      const values = listeners.get(type) ?? new Set();
      values.add(listener);
      listeners.set(type, values);
    },
    removeEventListener(type: string, listener: WindowListener) {
      listeners.get(type)?.delete(listener);
    },
  };
  function dispatch(type: string, event: WindowEvent) {
    for (const listener of listeners.get(type) ?? []) listener(event);
  }
  function dispatchMessage(event: { source: unknown; origin: string; ports: MessagePort[]; data: unknown }) {
    dispatch('message', event as unknown as MessageEvent<unknown>);
  }
  return {
    dispatchMessage,
    dispatchHostMessage(data: unknown, ports: MessagePort[] = [], origin = 'https://tavern.example') {
      dispatchMessage({ source: parent, origin, ports, data });
    },
    parent,
    target: target as unknown as Window,
    dispatch,
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createBridgeHarness(
  harness: ReturnType<typeof createWindowHarness>,
  options: Partial<Omit<Parameters<typeof createWorkshopTavernBridgeClient>[0], 'targetWindow'>> = {},
) {
  const bridge = createWorkshopTavernBridgeClient({
    reportingAvailable: false,
    targetWindow: harness.target,
    runner: clock().runner,
    ...options,
  });
  const disconnect = bridge.connect();
  const channel = new MessageChannel();
  return { bridge, disconnect, channel };
}

function parentMessageCalls(
  harness: ReturnType<typeof createWindowHarness>,
  codec: { safeDecode(value: unknown): { success: boolean } } = workshopTavernFrameMessageCodec,
) {
  return vi.mocked(harness.parent.postMessage).mock.calls.filter(
    ([message]) => codec.safeDecode(message).success,
  );
}

function startReadyHost(channel: MessageChannel) {
  channel.port2.addEventListener('message', (event) => {
    const decoded = workshopTavernFrameMessageCodec.decode(event.data);
    if (decoded.data.type === 'handshake') {
      channel.port2.postMessage(ready(decoded.data.actionId));
    }
  });
  channel.port2.start();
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
      transferableSnapshots: true,
      pageOwnedChrome: true,
    },
  });
}

function terminalReady(
  terminalActionId: string,
  actionId = 'connect_0123456789',
  identity: Readonly<{ channelId: string; sessionNonce: string }> = { channelId, sessionNonce },
) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    ...identity,
    type: 'terminal-ready',
    actionId,
    releaseId: 'release-1',
    generation: 1,
    terminalActionId,
  });
}

function modalState(
  dismissible: boolean,
  actionId = 'connect_0123456789',
) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'modal-state',
    actionId,
    dismissible,
  });
}

function theme(themeMode: 'light' | 'dark', actionId = 'connect_0123456789') {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'theme',
    actionId,
    theme: themeMode,
  });
}

function sessionInvalidated(
  reason: 'character-changed' | 'closed' | 'reloaded',
) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'session-invalidated',
    actionId: 'action_invalidated_0123456789',
    reason,
  });
}

function snapshotBytes(snapshotId = 'snapshot_0123456789') {
  return encodeWorkshopTavernSnapshotBytesV1({
    ...emptyTavernSnapshot(),
    snapshotId,
    cardName: '桃幽',
  });
}

function snapshot(actionId: string) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'snapshot',
    actionId,
    snapshotId: 'snapshot_0123456789',
    snapshotBytes: snapshotBytes(),
  });
}

const artifactSha256 = 'a'.repeat(64);
const releaseDocumentSha256 = 'b'.repeat(64);

function plan(): WorkshopTavernApplyPlan {
  const release = {
    packageId: 'mod:publisher.example',
    version: '1.0.0',
    artifact: {
      sha256: artifactSha256,
      byteLength: 4,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    releaseDocumentSha256,
  } as const;
  return {
    kind: 'source-target',
    snapshotId: 'snapshot_0123456789',
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256: 'c'.repeat(64),
    },
    evidence: [release],
    source: {
      packages: [],
      cardRegexes: [],
      primaryWorldbooks: [],
      cardScripts: [],
      replacements: [],
    },
    target: {
      packages: [{
        release: {
          packageId: release.packageId,
          version: release.version,
          artifactSha256: release.artifact.sha256,
          releaseDocumentSha256: release.releaseDocumentSha256,
        },
        installationOwnership: 'manual',
        contentVersion: 1,
        entries: [{
          entryId: 'entry_worldbook_test',
          kind: 'worldbook',
          enabled: true,
          body: { mode: 'restore-signed' },
        }],
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
      cardScripts: [],
      replacements: [],
    },
  };
}

function artifact(): WorkshopTavernArtifactTransferV1 {
  return {
    release: plan().evidence[0]!,
    releaseDocumentBytes: new Uint8Array([1, 2, 3]),
    artifactBytes: new Uint8Array([4, 5, 6, 7]),
  };
}

function registrySnapshot(): WorkshopTavernRegistrySnapshotTransferV1 {
  return {
    descriptorBytes: new Uint8Array([8, 9]),
    indexBytes: new Uint8Array([10, 11]),
  };
}

function applyResult(actionId: string) {
  return workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'result',
    actionId,
    sourceSnapshotId: 'snapshot_0123456789',
    snapshotId: 'snapshot_replayed_0123456789',
    snapshotBytes: snapshotBytes('snapshot_replayed_0123456789'),
    partial: false,
  });
}

/**
 * A ready bridge with one pending apply the host received and, when
 * `admitted`, acknowledged as writing.
 */
async function startApply(actionId: string, admitted = true) {
  const harness = createWindowHarness();
  const { bridge, disconnect, channel } = createBridgeHarness(harness, {
    createActionId: () => actionId,
  });
  let deliver!: () => void;
  const delivered = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  channel.port2.addEventListener('message', (event) => {
    const decoded = workshopTavernFrameMessageCodec.decode(event.data);
    if (decoded.data.type === 'handshake') {
      channel.port2.postMessage(ready(decoded.data.actionId));
    } else if (decoded.data.type === 'apply-prepared') {
      if (admitted) {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'apply-state',
          actionId,
          state: 'mutating',
        }));
      }
      deliver();
    }
  });
  channel.port2.start();
  harness.dispatchHostMessage(ready(), [channel.port1]);
  await waitForBridgeStatus(bridge, 'ready');
  let admit!: () => void;
  const admission = new Promise<void>((resolve) => {
    admit = resolve;
  });
  const settlements: unknown[] = [];
  const outcome = bridge.applyPrepared('preview_0123456789', () => admit()).then(
    (result) => {
      settlements.push(result);
      return result;
    },
    (error: unknown) => {
      settlements.push(error);
      return error;
    },
  );
  await delivered;
  if (admitted) await admission;
  return {
    harness,
    bridge,
    channel,
    outcome,
    settlements,
    close() {
      disconnect();
      channel.port2.close();
    },
  };
}

/**
 * Offers a terminal-only replay port as the host does and answers its
 * handshake with `terminal-ready` and the retained result.
 */
function offerTerminalReplay(
  harness: ReturnType<typeof createWindowHarness>,
  terminalActionId: string,
) {
  const replay = new MessageChannel();
  const received: string[] = [];
  const acknowledged = new Promise<void>((resolve) => {
    replay.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      received.push(decoded.data.type);
      if (decoded.data.type === 'handshake') {
        replay.port2.postMessage(terminalReady(terminalActionId, decoded.data.actionId));
        replay.port2.postMessage(applyResult(terminalActionId));
      } else if (decoded.data.type === 'terminal-ack') {
        resolve();
      }
    });
  });
  replay.port2.start();
  harness.dispatchHostMessage(terminalReady(terminalActionId), [replay.port1]);
  return {
    received,
    acknowledged,
    close() {
      replay.port2.close();
    },
  };
}

describe('Workshop Tavern iframe bridge', () => {
  it('renders as unavailable without touching window during SSR', async () => {
    const bridge = getBrowserWorkshopTavernBridgeClient(false);

    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    expect(bridge.getServerSnapshot()).toEqual({ status: 'unavailable' });
    await expect(bridge.captureSnapshot()).rejects.toMatchObject({
      code: 'WORKSHOP_TAVERN_BRIDGE_TRANSPORT_FAILED',
      operation: 'capture',
      reason: 'unavailable',
    });
  });

  it('keeps legacy connection offers available when discovery delivery throws', async () => {
    const harness = createWindowHarness();
    vi.mocked(harness.parent.postMessage).mockImplementation((message: unknown) => {
      if (workshopTavernConnectionRequestCodec.safeDecode(message).success) {
        throw new Error('Discovery delivery unavailable');
      }
    });
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    try {
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      harness.dispatchHostMessage(ready('legacy_attempt_0123456789'), [channel.port1]);
      await vi.waitFor(() => expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' }));
    } finally {
      disconnect();
      channel.port2.close();
    }
  });

  // Host ready/snapshot shapes: shipped e69328810 (v1) and e98d71bee (v2).
  // Both historical envelopes use the same non-failure data; freeze it independently
  // of the current host encoder and its capabilities schema.
  const frozenHostReadyData = {
    source: 'daoyuan-workshop-tavern-host',
    channelId: 'channel_0123456789',
    sessionNonce: 'session_0123456789',
    type: 'ready',
    actionId: 'connect_0123456789',
    releaseId: 'release-1',
    generation: 1,
    capabilities: {
      captureSnapshot: true,
      prepareApply: true,
      applyPrepared: true,
      transferableArtifacts: true,
      transferableSnapshots: true,
      pageOwnedChrome: true,
    },
  } as const;
  // Verbatim canonical fixtures from the protocol owner workshop-tavern/contracts.test.ts.
  const frozenRawV1SnapshotBytes = `{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v1_0123456789","worldbookEntries":[{"entry":{"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"name":"Managed entry","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"uid":1},"managed":null,"source":"managed-additional","sourceId":"source_v1_0123456789"}]}`;
  const frozenSnapshotEnvelopeV2Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"Managed entry","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":null,"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":2}`;
  const frozenSnapshotEnvelopeV3Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"[MOD][包名][1.0.0][条目名]","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":{"artifactSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","entryId":"entry_01890d57-02d8-7cc1-98a1-123456789abc","kind":"worldbook","packageId":"mod:pub_v1_11111111111111111111111111111111.package","version":"1.0.0"},"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":3}`;

  it.each([
    {
      ready: { schemaVersion: 1, data: frozenHostReadyData },
      snapshotId: 'snapshot_v1_0123456789',
      snapshotJson: frozenRawV1SnapshotBytes,
    },
    {
      ready: { schemaVersion: 2, data: frozenHostReadyData },
      snapshotId: 'snapshot_v2_0123456789',
      snapshotJson: frozenSnapshotEnvelopeV2Bytes,
    },
    {
      ready: { schemaVersion: 3, data: frozenHostReadyData },
      snapshotId: 'snapshot_v2_0123456789',
      snapshotJson: frozenSnapshotEnvelopeV3Bytes,
    },
  ] as const)('connects and captures through frozen V$ready.schemaVersion host input', async (fixture) => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => 'capture_0123456789',
    });
    const hostMessages: unknown[] = [];
    let transferredByteLength: number | undefined;
    channel.port2.addEventListener('message', (event) => {
      hostMessages.push(event.data);
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(fixture.ready);
      } else if (decoded.data.type === 'capture-snapshot') {
        const historicalBytes = new TextEncoder().encode(fixture.snapshotJson);
        channel.port2.postMessage({
          schemaVersion: fixture.ready.schemaVersion,
          data: {
            source: 'daoyuan-workshop-tavern-host',
            channelId: 'channel_0123456789',
            sessionNonce: 'session_0123456789',
            type: 'snapshot',
            actionId: 'capture_0123456789',
            snapshotId: fixture.snapshotId,
            snapshotBytes: historicalBytes,
          },
        }, [historicalBytes.buffer]);
        transferredByteLength = historicalBytes.byteLength;
      }
    });
    channel.port2.start();

    harness.dispatchHostMessage(fixture.ready, [channel.port1]);

    try {
      await waitForBridgeStatus(bridge, 'ready');
      expect(bridge.getSnapshot()).toEqual({
        status: 'ready',
        releaseId: 'release-1',
        generation: 1,
        dismissible: true,
      });
      await expect(bridge.captureSnapshot()).resolves.toEqual({
        snapshotId: fixture.snapshotId,
        snapshotBytes: new TextEncoder().encode(fixture.snapshotJson),
      });
      expect(transferredByteLength).toBe(0);
      expect(hostMessages).toHaveLength(2);
      expect(workshopTavernFrameMessageCodec.decode(hostMessages[0]).data)
        .toMatchObject({
          type: 'handshake',
          actionId: 'connect_0123456789',
          capabilities: { pageOwnedChrome: true },
        });
    } finally {
      disconnect();
      channel.port2.close();
    }
  });

  it('sends a separate consent signal only after the current host is ready and revokes it when switched off', async () => {
    const harness = createWindowHarness();
    vi.stubGlobal('window', harness.target);
    const { bridge, disconnect, channel } = createBridgeHarness(harness, { reportingAvailable: true });
    startReadyHost(channel);
    const consentMessages = () => parentMessageCalls(harness, workshopTavernReportingMessageCodec);

    expect(writeErrorReportingPreference(true)).toBe(true);
    expect(consentMessages()).toEqual([]);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const consentMessage = (enabled: boolean) => ({
      schemaVersion: 1,
      data: {
        source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
        type: 'consent',
        connectionActionId: 'connect_0123456789',
        channelId,
        sessionNonce,
        enabled,
      },
    });
    expect(consentMessages().at(-1)).toEqual([
      consentMessage(true), 'https://tavern.example',
    ]);

    expect(writeErrorReportingPreference(false)).toBe(true);
    expect(consentMessages().at(-1)).toEqual([
      consentMessage(false), 'https://tavern.example',
    ]);
    expect(bridge.getSnapshot().status).toBe('ready');

    expect(writeErrorReportingPreference(true)).toBe(true);
    expect(consentMessages().at(-1)).toEqual([
      consentMessage(true), 'https://tavern.example',
    ]);
    disconnect();
    expect(consentMessages()).toEqual([
      [consentMessage(true), 'https://tavern.example'],
      [consentMessage(false), 'https://tavern.example'],
      [consentMessage(true), 'https://tavern.example'],
      [consentMessage(false), 'https://tavern.example'],
    ]);
    channel.port2.close();
  });

  it('does not grant Tavern reporting when deployment reporting is unavailable', async () => {
    const harness = createWindowHarness();
    vi.stubGlobal('window', harness.target);
    expect(writeErrorReportingPreference(true)).toBe(true);
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    expect(parentMessageCalls(harness, workshopTavernReportingMessageCodec)).toEqual([]);
    disconnect();
    channel.port2.close();
  });

  it.each([
    ['Android Tauri HTTP', 'http://tauri.localhost', 'http://tauri.localhost'],
    ['Android Tauri HTTPS', 'https://tauri.localhost', 'https://tauri.localhost'],
    ['macOS Tauri', 'tauri://localhost', 'tauri://localhost'],
    ['opaque WebView', 'null', '*'],
  ])(
    'connects from %s and addresses its parent safely',
    async (_platform, origin, expectedTargetOrigin) => {
      const harness = createWindowHarness();
      const { bridge, disconnect, channel } = createBridgeHarness(harness);
      startReadyHost(channel);

      try {
        harness.dispatchHostMessage(ready(), [channel.port1], origin);

        await vi.waitFor(() => {
          expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
        });
        bridge.dismissModal();
        const dismissals = parentMessageCalls(harness);
        expect(dismissals).toHaveLength(1);
        const [dismissEnvelope, targetOrigin] = dismissals[0]!;
        expect(targetOrigin).toBe(expectedTargetOrigin);
        expect(workshopTavernFrameMessageCodec.decode(dismissEnvelope).data)
          .toMatchObject({
            type: 'dismiss-modal',
            actionId: 'connect_0123456789',
          });
      } finally {
        disconnect();
        channel.port2.close();
      }
    },
  );

  it('fails closed when an opaque parent changes its serialized origin', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);

    try {
      harness.dispatchHostMessage(ready(), [channel.port1], 'null');
      await vi.waitFor(() => {
        expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
      });

      const mismatched = new MessageChannel();
      const closeMismatchedPort = vi.spyOn(mismatched.port1, 'close');
      try {
        harness.dispatchHostMessage(ready('mismatched_attempt_0123456789'), [mismatched.port1]);

        expect(closeMismatchedPort).toHaveBeenCalledOnce();
        expect(bridge.getSnapshot()).toMatchObject({
          status: 'invalidated',
          reason: 'protocol',
          dismissible: true,
          failure: { failureId: expect.any(String) },
        });
        expect(consoleError).toHaveBeenCalledOnce();
        expect(consoleError).toHaveBeenCalledWith(
          expect.stringContaining('window_message_identity'),
          expect.objectContaining({ code: 'window-message-mismatched' }),
        );
      } finally {
        mismatched.port2.close();
      }
    } finally {
      disconnect();
      channel.port2.close();
    }
  });

  it.each([
    ['another extension object', { source: 'other-extension', type: 'connect' }],
    ['an unrelated versioned envelope', { schemaVersion: 1, data: { source: 'other-extension' } }],
    ['an unrelated unknown version', { schemaVersion: 99, data: null }],
    ['a string', 'connect'],
    ['nothing', null],
  ])('ignores %s the Tavern page sends with a port, before and after connecting', async (_label, message) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    const channels = [new MessageChannel(), new MessageChannel()] as const;
    const closed = channels.map(({ port1 }) => vi.spyOn(port1, 'close'));

    try {
      harness.dispatchHostMessage(message, [channels[0].port1]);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      harness.dispatchHostMessage(ready(), [channel.port1]);
      await vi.waitFor(() => {
        expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
      });
      harness.dispatchHostMessage(message, [channels[1].port1]);

      expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
      // The port belongs to whoever sent it.
      for (const close of closed) expect(close).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      disconnect();
      for (const { port1, port2 } of channels) { port1.close(); port2.close(); }
      channel.port2.close();
    }
  });

  it('publishes trusted host theme changes without reconnecting', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);

    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    channel.port2.postMessage(theme('light'));
    await vi.waitFor(() => {
      expect(bridge.getSnapshot()).toMatchObject({
        status: 'ready',
        theme: 'light',
      });
    });

    channel.port2.postMessage(theme('dark'));
    await vi.waitFor(() => {
      expect(bridge.getSnapshot()).toMatchObject({
        status: 'ready',
        theme: 'dark',
      });
    });

    disconnect();
    channel.port2.close();
  });

  it('keeps trusted modal control after the business port is invalidated', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    harness.dispatchHostMessage(modalState(false));
    expect(bridge.getSnapshot()).toMatchObject({
      status: 'ready',
      dismissible: false,
    });
    bridge.dismissModal();
    expect(parentMessageCalls(harness)).toEqual([]);

    harness.dispatchHostMessage(modalState(true));
    channel.port1.dispatchEvent(new MessageEvent('messageerror'));
    expect(bridge.getSnapshot()).toMatchObject({
      status: 'invalidated',
      reason: 'protocol',
      dismissible: true,
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('port_messageerror'),
      expect.any(Error),
    );

    bridge.dismissModal();
    const dismissals = parentMessageCalls(harness);
    expect(dismissals).toHaveLength(1);
    const [dismissEnvelope, targetOrigin] = dismissals[0]!;
    expect(targetOrigin).toBe('https://tavern.example');
    expect(workshopTavernFrameMessageCodec.decode(dismissEnvelope).data)
      .toMatchObject({
        type: 'dismiss-modal',
        actionId: 'connect_0123456789',
      });

    disconnect();
    channel.port2.close();
  });

  it('routes ready-frame Escape through trusted modal control', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    harness.dispatchHostMessage(modalState(false));
    const lockedEscape = Object.assign(
      new Event('keydown', { cancelable: true }),
      { key: 'Escape' },
    ) as KeyboardEvent;
    harness.dispatch('keydown', lockedEscape);
    expect(lockedEscape.defaultPrevented).toBe(false);
    expect(parentMessageCalls(harness)).toEqual([]);

    harness.dispatchHostMessage(modalState(true));
    const readyEscape = Object.assign(
      new Event('keydown', { cancelable: true }),
      { key: 'Escape' },
    ) as KeyboardEvent;
    harness.dispatch('keydown', readyEscape);

    expect(readyEscape.defaultPrevented).toBe(true);
    const dismissals = parentMessageCalls(harness);
    expect(dismissals).toHaveLength(1);
    const [dismissEnvelope] = dismissals[0]!;
    expect(workshopTavernFrameMessageCodec.decode(dismissEnvelope).data)
      .toMatchObject({
        type: 'dismiss-modal',
        actionId: 'connect_0123456789',
      });

    disconnect();
    expect(harness.listenerCount('keydown')).toBe(0);
    channel.port2.close();
  });

  it('uses trusted modal state instead of unrelated business failures to unlock', async () => {
    const harness = createWindowHarness();
    const actions = ['apply_0123456789', 'cancel_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    let finishMutation: (() => void) | undefined;
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
      } else if (decoded.data.type === 'apply-prepared') {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'apply-state',
          actionId: decoded.data.actionId,
          state: 'mutating',
        }));
        harness.dispatchHostMessage(modalState(false));
        finishMutation = () => {
          channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
            source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
            channelId,
            sessionNonce,
            type: 'result',
            actionId: decoded.data.actionId,
            sourceSnapshotId: 'snapshot_0123456789',
            snapshotId: 'snapshot_terminal_0123456789',
            snapshotBytes: snapshotBytes('snapshot_terminal_0123456789'),
            partial: false,
          }));
          harness.dispatchHostMessage(modalState(true));
        };
      } else if (decoded.data.type === 'cancel') {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'failure',
          actionId: decoded.data.actionId,
          code: 'cancelled',
          partial: false,
          evidence: {},
        }));
      }
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const apply = bridge.applyPrepared('preview_0123456789');
    await vi.waitFor(() => {
      expect(bridge.getSnapshot()).toMatchObject({ dismissible: false });
    });
    await expect(bridge.cancelPrepared()).resolves.toBeUndefined();

    expect(bridge.getSnapshot()).toMatchObject({ dismissible: false });
    bridge.dismissModal();
    expect(parentMessageCalls(harness)).toEqual([]);

    finishMutation?.();
    await expect(apply).resolves.toMatchObject({
      snapshotId: 'snapshot_terminal_0123456789',
    });
    expect(bridge.getSnapshot()).toMatchObject({ dismissible: true });
    bridge.dismissModal();
    expect(parentMessageCalls(harness)).toHaveLength(1);

    disconnect();
    channel.port2.close();
  });

  it('accepts legacy replacement offers when an old host ignores discovery', async () => {
    const harness = createWindowHarness();
    const lostChannel = new MessageChannel();
    harness.dispatchHostMessage(ready('lost_attempt_0123456789'), [lostChannel.port1]);

    const bridge = createWorkshopTavernBridgeClient({
      reportingAvailable: false,
      targetWindow: harness.target,
    });
    const disconnect = bridge.connect();
    const unconfirmedChannel = new MessageChannel();
    let replacedPortClosed = false;
    unconfirmedChannel.port2.addEventListener('close', () => { replacedPortClosed = true; });
    unconfirmedChannel.port2.start();
    harness.dispatchHostMessage(ready('unconfirmed_attempt_0123456789'), [unconfirmedChannel.port1]);
    const retryChannel = new MessageChannel();
    let handshakeActionId: string | null = null;
    retryChannel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        handshakeActionId = decoded.data.actionId;
        retryChannel.port2.postMessage(ready(decoded.data.actionId));
      }
    });
    retryChannel.port2.start();

    try {
      harness.dispatchHostMessage(ready('retry_attempt_0123456789'), [retryChannel.port1]);

      await vi.waitFor(() => expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' }));
      expect(handshakeActionId).toBe('retry_attempt_0123456789');
      await vi.waitFor(() => expect(replacedPortClosed).toBe(true));
    } finally {
      disconnect();
      lostChannel.port1.close();
      lostChannel.port2.close();
      unconfirmedChannel.port1.close();
      unconfirmedChannel.port2.close();
      retryChannel.port2.close();
    }
  });

  describe('host message failure evidence', () => {
    const hostEvidence = {
      ledger: { status: 'not-read' as const },
      hostRead: {
        status: 'settled-with-error' as const,
        operation: 'getWorldbook',
        elapsedMs: 40,
        deadlineMs: 30_000,
        requests: [{ endpoint: 'worldbook' as const, phase: 'failed' as const, elapsedMs: 40 }],
        omittedRequestCount: 0,
      },
    };

    async function rejectCapture(failure: (actionId: string) => unknown) {
      const harness = createWindowHarness();
      const { bridge, disconnect, channel } = createBridgeHarness(harness, {
        createActionId: () => 'capture_0123456789',
      });
      channel.port2.addEventListener('message', (event) => {
        const decoded = workshopTavernFrameMessageCodec.decode(event.data);
        if (decoded.data.type === 'handshake') {
          channel.port2.postMessage(ready(decoded.data.actionId));
        } else if (decoded.data.type === 'capture-snapshot') {
          channel.port2.postMessage(failure(decoded.data.actionId));
        }
      });
      channel.port2.start();
      harness.dispatchHostMessage(ready(), [channel.port1]);
      await waitForBridgeStatus(bridge, 'ready');
      const error = await bridge.captureSnapshot().catch((reason: unknown) => reason);
      disconnect();
      channel.port2.close();
      return error;
    }

    it('reads a shipped v7 host failure with its evidence unavailable', async () => {
      // Literal bytes a released v7 Scripts host sends.
      const error = await rejectCapture((actionId) => ({
        schemaVersion: 7,
        data: {
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce,
          type: 'failure', actionId, code: 'partial-apply', partial: true,
          diagnostic: { stage: 'apply-write', field: 'worldbook' },
        },
      }));
      expect(error).toBeInstanceOf(WorkshopTavernBridgeActionError);
      expect(error).toMatchObject({ controllerCode: 'partial-apply', partial: true, evidence: null });
    });

    it('keeps v8 host evidence and the announcing host release on the rejected action', async () => {
      const error = await rejectCapture((actionId) => workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce,
        type: 'failure', actionId, code: 'host-incompatible', partial: false,
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-request-failed' },
        evidence: hostEvidence,
      }));
      // The release the connected host announced, so the failure names its own Tavern runtime.
      expect(error).toMatchObject({ controllerCode: 'host-incompatible', evidence: hostEvidence, hostRelease: 'release-1' });
    });
  });

  it('preserves safe controller diagnostics on rejected actions', async () => {
    const harness = createWindowHarness();
    const actions = ['capture_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
      } else if (decoded.data.type === 'capture-snapshot') {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'failure',
          actionId: decoded.data.actionId,
          code: 'host-incompatible',
          partial: false,
          diagnostic: {
            stage: 'content-projection',
            field: 'worldbook-entry.strategy.keys-secondary.logic',
            reason: 'schema-invalid',
          },
          evidence: {},
        }));
      }
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const error = await bridge.captureSnapshot().catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(WorkshopTavernBridgeActionError);
    expect(error).toMatchObject({
      controllerCode: 'host-incompatible',
      actionId: 'capture_0123456789',
      partial: false,
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry.strategy.keys-secondary.logic',
            reason: 'schema-invalid',
      },
    });
    disconnect();
    channel.port2.close();
  });

  it('ignores unrelated offers but fails closed on a future parent envelope', () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({
      reportingAvailable: false,
      targetWindow: harness.target,
    });
    const disconnect = bridge.connect();

    for (const event of [
      { source: {}, origin: 'https://tavern.example', ports: [new MessageChannel().port1], data: ready() },
      { source: harness.parent, origin: '', ports: [new MessageChannel().port1], data: ready() },
      { source: harness.parent, origin: 'https://tavern.example', ports: [], data: ready() },
    ]) {
      harness.dispatchMessage(event);
    }

    expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });

    const futureChannel = new MessageChannel();
    harness.dispatchHostMessage({
        ...ready(),
        schemaVersion: WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION + 1,
      }, [futureChannel.port1]);

    expect(bridge.getSnapshot()).toMatchObject({
      status: 'failed',
      reason: 'controller-incompatible',
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('window_message_decoding'),
      expect.objectContaining({
        cause: expect.objectContaining({ issues: expect.any(Array) }),
      }),
    );
    disconnect();
    futureChannel.port2.close();
  });

  it('reports a port decoding cause without retaining the rejected message body', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');
    channel.port2.postMessage({ schemaVersion: 999, data: { payload: 'PRIVATE_REJECTED_MESSAGE_BODY' } });
    await waitForBridgeStatus(bridge, 'invalidated');
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('port_message_decoding'),
      expect.objectContaining({
        code: 'port-message-invalid', cause: expect.objectContaining({ issues: expect.any(Array) }),
      }),
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain('PRIVATE_REJECTED_MESSAGE_BODY');
    disconnect();
    channel.port2.close();
  });

  it('accepts the first offer after a cold document takes longer than five seconds', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    const channel = new MessageChannel();
    try {
      await clock().advance(7_000);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      channel.port2.addEventListener('message', (event) => {
        const decoded = workshopTavernFrameMessageCodec.decode(event.data);
        if (decoded.data.type === 'handshake') {
          channel.port2.postMessage(ready(decoded.data.actionId));
        }
      });
      channel.port2.start();
      harness.dispatchHostMessage(ready('cold_document_0123456789'), [channel.port1]);
      await waitForBridgeStatus(bridge, 'ready');
      expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      disconnect();
      channel.port2.close();
    }
  });

  it('bounds waiting for the initial host offer by the document navigation budget', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    try {
      await clock().advance(19_999);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      await clock().advance(1);
      expect(bridge.getSnapshot()).toMatchObject({ status: 'failed', reason: 'controller-incompatible', failure: { failureId: expect.any(String) } });
    } finally {
      disconnect();
    }
  });

  it('lets the host own controller readiness after sending the handshake', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    const channel = new MessageChannel();
    try {
      await clock().advance(7_000);
      harness.dispatchHostMessage(ready(), [channel.port1]);
      await clock().advance(6_100);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      channel.port2.postMessage(ready());
      await waitForBridgeStatus(bridge, 'ready');
      await clock().advance(20_000);
      expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      disconnect();
      channel.port2.close();
    }
  });

  it('does not let unrelated offers shorten or renew the initial wait', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    const channel = new MessageChannel();
    try {
      await clock().advance(7_000);
      for (const event of [
        { source: {}, origin: 'https://tavern.example', ports: [channel.port1] },
        { source: harness.parent, origin: '', ports: [channel.port1] },
        { source: harness.parent, origin: 'https://tavern.example', ports: [] },
      ]) {
        harness.dispatchMessage({ ...event, data: ready() });
      }
      await clock().advance(12_999);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      await clock().advance(1);
      expect(bridge.getSnapshot()).toMatchObject({ status: 'failed', reason: 'controller-incompatible', failure: { code: 'window-message-ports-invalid' } });
    } finally {
      disconnect();
      channel.port1.close();
      channel.port2.close();
    }
  });

  it('clears the initial-offer deadline on pagehide and reconnects with a fresh budget', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    await clock().advance(7_000);
    harness.dispatch('pagehide', {} as PageTransitionEvent);
    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    await clock().advance(20_000);
    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    expect(consoleError).not.toHaveBeenCalled();
    disconnect();
    expect(harness.listenerCount('message')).toBe(0);
    const disconnectAgain = bridge.connect();
    try {
      await clock().advance(19_999);
      expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
      await clock().advance(1);
      expect(bridge.getSnapshot()).toMatchObject({ status: 'failed', reason: 'controller-incompatible', failure: { failureId: expect.any(String) } });
    } finally {
      disconnectAgain();
    }
  });

  it('closes an active offered port on pagehide', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const bridge = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    const disconnect = bridge.connect();
    const channel = new MessageChannel();
    const close = vi.spyOn(channel.port1, 'close');
    harness.dispatchHostMessage(ready(), [channel.port1]);
    harness.dispatch('pagehide', {} as PageTransitionEvent);
    expect(close).toHaveBeenCalledOnce();
    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    await clock().advance(20_000);
    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    expect(consoleError).not.toHaveBeenCalled();
    disconnect();
    channel.port2.close();
  });

  it('reports the original handshake delivery failure before invalidation', () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    const handshakeError = new Error('detached handshake port');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(channel.port1, 'postMessage').mockImplementationOnce(() => {
      throw handshakeError;
    });

    harness.dispatchHostMessage(ready(), [channel.port1]);

    expect(bridge.getSnapshot()).toMatchObject({
      status: 'failed',
      reason: 'controller-incompatible',
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('handshake_delivery'),
      handshakeError,
    );
    disconnect();
    channel.port2.close();
  });

  it.each(['capture', 'prepare', 'apply', 'cancel'] as const)(
    'settles an unsent %s exactly once and keeps the connection ready',
    async (operation) => {
      const harness = createWindowHarness();
      const { bridge, disconnect, channel } = createBridgeHarness(harness, {
        createActionId: () => `${operation}_not_delivered_0123456789`,
      });
      startReadyHost(channel);
      harness.dispatchHostMessage(ready(), [channel.port1]);
      await waitForBridgeStatus(bridge, 'ready');

      const deliveryError = new Error(`${operation} port detached`);
      vi.spyOn(channel.port1, 'postMessage').mockImplementationOnce(() => {
        throw deliveryError;
      });
      const request = (() => {
        switch (operation) {
          case 'capture':
            return bridge.captureSnapshot();
          case 'prepare':
            return bridge.prepareApply(plan(), registrySnapshot, [artifact()]);
          case 'apply':
            return bridge.applyPrepared('preview_0123456789');
          case 'cancel':
            return bridge.cancelPrepared();
        }
      })();
      const error = await request.catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(WorkshopTavernBridgeTransportError);
      expect(error).toMatchObject({
        code: 'WORKSHOP_TAVERN_BRIDGE_TRANSPORT_FAILED',
        operation,
        reason: 'not-delivered',
        cause: deliveryError,
        diagnostic: { stage: 'bridge-delivery', durationMs: 0 },
        actionId: expect.any(String),
        hostRelease: 'release-1',
      });
      await clock().advance(20_000);
      expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });

      disconnect();
      channel.port2.close();
    },
  );

  it.each(['capture', 'prepare'] as const)('allows slow %s actions until their deadline without poisoning the port', async (operation) => {
    const harness = createWindowHarness();
    const actions = [
      'capture_timeout_0123456789',
      'capture_retry_0123456789',
    ];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    let actionRequests = 0;
    let receiveAction!: () => void;
    const actionReceived = new Promise<void>((resolve) => { receiveAction = resolve; });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
      } else if (decoded.data.type === 'capture-snapshot' || decoded.data.type === 'prepare-apply') {
        actionRequests += 1;
        receiveAction();
        if (actionRequests === 2) {
          const response = operation === 'capture'
            ? snapshot(decoded.data.actionId)
            : workshopTavernHostMessageCodec.encode({
              source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
              channelId,
              sessionNonce,
              type: 'prepared',
              actionId: decoded.data.actionId,
              snapshotId: 'snapshot_0123456789',
              previewId: 'preview_0123456789',
              planHash: 'a'.repeat(64),
            });
          // The host answers the retry after twenty-five seconds on the test's clock.
          runnerTimers(clock().runner).setTimeout(() => channel.port2.postMessage(response), 25_000);
        }
      }
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const performAction = () => operation === 'capture'
      ? bridge.captureSnapshot()
      : bridge.prepareApply(plan(), registrySnapshot, []);
    let settled = false;
    const first = performAction().catch((reason: unknown) => reason).finally(() => {
      settled = true;
    });
    await actionReceived;
    await clock().advance(20_000);
    expect(settled).toBe(false);
    await clock().advance(39_999);
    expect(settled).toBe(false);
    await clock().advance(1);
    expect(settled).toBe(true);

    await expect(first).resolves.toMatchObject({
      operation,
      reason: 'timeout',
      diagnostic: { stage: 'bridge-response', durationMs: 60_000, budgetMs: 60_000, dispatchMs: 0 },
      actionId: expect.any(String),
      hostRelease: 'release-1',
    });
    const retry = performAction();
    await vi.waitFor(() => expect(actionRequests).toBe(2));
    await clock().advance(25_000);
    await expect(retry).resolves.toMatchObject({
      snapshotId: 'snapshot_0123456789',
    });
    expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });

    disconnect();
    channel.port2.close();
  });

  it('reports the original dismissal delivery failure before recovery', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    const dismissalError = new Error('host window unavailable');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');
    harness.dispatchHostMessage(modalState(true));
    vi.mocked(harness.parent.postMessage).mockImplementationOnce(() => {
      throw dismissalError;
    });

    bridge.dismissModal();

    expect(bridge.getSnapshot()).toMatchObject({
      status: 'invalidated',
      reason: 'protocol',
      dismissible: true,
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('dismissal_delivery'),
      dismissalError,
    );
    disconnect();
    channel.port2.close();
  });

  it('fails the active attempt on a transferred-port messageerror', () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    harness.dispatchHostMessage(ready('message_error_attempt_0123456789'), [channel.port1]);

    channel.port1.dispatchEvent(new MessageEvent('messageerror'));

    expect(bridge.getSnapshot()).toMatchObject({
      status: 'failed',
      reason: 'controller-incompatible',
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('port_messageerror'),
      expect.objectContaining({ code: 'port-messageerror' }),
    );
    disconnect();
    channel.port2.close();
  });

  it('rejects pending work as an already-owned session termination', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => 'capture_pending_0123456789',
    });
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const pending = bridge.captureSnapshot().catch((error: unknown) => error);
    channel.port1.dispatchEvent(new MessageEvent('messageerror'));

    const terminated = await pending;
    expect(terminated).toBeInstanceOf(WorkshopTavernSessionTerminatedError);
    expect(terminated).toMatchObject({ actionId: 'capture_pending_0123456789', hostRelease: 'release-1' });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('port_messageerror'),
      expect.objectContaining({ code: 'port-messageerror' }),
    );
    disconnect();
    channel.port2.close();
  });

  it('keeps expected invalidation stable after delayed window signals', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    channel.port2.postMessage(sessionInvalidated('character-changed'));
    await waitForBridgeStatus(bridge, 'invalidated');
    harness.dispatchHostMessage(modalState(false));

    const delayed = new MessageChannel();
    const closeDelayedPort = vi.spyOn(delayed.port1, 'close');
    harness.dispatchHostMessage(ready('delayed_ready_0123456789'), [delayed.port1]);
    harness.dispatch('messageerror', {
      source: harness.parent,
      origin: 'https://tavern.example',
      ports: [],
    } as unknown as MessageEvent<unknown>);

    expect(closeDelayedPort).toHaveBeenCalledOnce();
    expect(bridge.getSnapshot()).toEqual({
      status: 'invalidated',
      reason: 'character-changed',
      dismissible: false,
    });
    expect(consoleError).not.toHaveBeenCalled();
    disconnect();
    channel.port2.close();
    delayed.port2.close();
  });

  it('transfers artifact buffers exactly once without cloning them into the iframe', async () => {
    const harness = createWindowHarness();
    const actions = ['prepare_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    const received: WorkshopTavernArtifactTransferV1[] = [];
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'prepare-apply') return;
      received.push(...decoded.data.artifacts);
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'prepared',
        actionId: decoded.data.actionId,
        snapshotId: decoded.data.plan.snapshotId,
        previewId: 'preview_0123456789',
        planHash: 'd'.repeat(64),
      }));
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const transfer = artifact();
    await expect(bridge.prepareApply(
      plan(),
      registrySnapshot,
      [transfer],
    )).resolves.toMatchObject({
      snapshotId: 'snapshot_0123456789',
      previewId: 'preview_0123456789',
    });

    expect(transfer.releaseDocumentBytes.byteLength).toBe(0);
    expect(transfer.artifactBytes.byteLength).toBe(0);
    expect([...received[0].releaseDocumentBytes]).toEqual([1, 2, 3]);
    expect([...received[0].artifactBytes]).toEqual([4, 5, 6, 7]);
    disconnect();
    channel.port2.close();
  });

  it('copies Registry proof bytes for every consecutive preparation', async () => {
    const harness = createWindowHarness();
    const actions = [
      'prepare_registry_first_0123456789',
      'prepare_registry_second_0123456789',
    ];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    const received: number[][][] = [];
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'prepare-apply') return;
      received.push([
        [...decoded.data.registrySnapshot.descriptorBytes],
        [...decoded.data.registrySnapshot.indexBytes],
        ...decoded.data.historicalDocuments?.map(item => [...item.bytes]) ?? [],
      ]);
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'prepared',
        actionId: decoded.data.actionId,
        snapshotId: decoded.data.plan.snapshotId,
        previewId: `preview_registry_${received.length}_0123456789`,
        planHash: 'd'.repeat(64),
      }));
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const proof = vi.fn(registrySnapshot);
    const history = new Uint8Array([12, 13]);
    await bridge.prepareApply(plan(), proof, [], [{ packageId: 'mod:publisher.history', version: '1.0.0', bytes: history }]);
    expect(history.byteLength).toBe(0);
    await bridge.prepareApply(plan(), proof, []);

    expect(proof).toHaveBeenCalledTimes(2);
    for (const { value } of proof.mock.results) {
      expect(value.descriptorBytes.byteLength).toBe(0);
      expect(value.indexBytes.byteLength).toBe(0);
    }
    expect(received).toEqual([
      [[8, 9], [10, 11], [12, 13]],
      [[8, 9], [10, 11]],
    ]);
    disconnect();
    channel.port2.close();
  });

  it('sends every plan V3 in frame Envelope v3 and keeps other messages down-level', async () => {
    const harness = createWindowHarness();
    const actions = ['prepare_scriptless_0123456789', 'prepare_scripts_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    const versions: Array<[string, unknown]> = [];
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      versions.push([decoded.data.type, (event.data as { schemaVersion: unknown }).schemaVersion]);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'prepare-apply') return;
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'prepared',
        actionId: decoded.data.actionId,
        snapshotId: decoded.data.plan.snapshotId,
        previewId: `preview_${versions.length}_0123456789`,
        planHash: 'd'.repeat(64),
      }));
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const scriptless = plan();
    const target = scriptless.target.packages[0]!;
    const withScript = {
      ...scriptless,
      target: {
        ...scriptless.target,
        packages: [{
          ...target,
          contentVersion: 2 as const,
          entries: [...target.entries, {
            entryId: 'entry_018f0000-0000-7000-8000-000000000201',
            kind: 'script' as const,
            enabled: true,
            body: { mode: 'restore-signed' as const },
          }],
        }],
      },
    };
    await bridge.prepareApply(scriptless, registrySnapshot, []);
    await bridge.prepareApply(withScript, registrySnapshot, []);

    // Plans are always V3, which only frame Envelope v3 holds; a host that
    // cannot read it refuses the plan instead of omitting replacements.
    expect(versions).toEqual([
      ['handshake', 1],
      ['prepare-apply', 3],
      ['prepare-apply', 3],
    ]);
    disconnect();
    channel.port2.close();
  });

  it('invalidates the port and pending capability on pagehide', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness);
    const closePort = vi.spyOn(channel.port1, 'close');
    startReadyHost(channel);
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    harness.dispatch('pagehide', {} as PageTransitionEvent);

    expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
    expect(closePort).toHaveBeenCalledTimes(1);
    await expect(bridge.captureSnapshot()).rejects.toMatchObject({
      operation: 'capture',
      reason: 'unavailable',
    });
    disconnect();
    channel.port2.close();
  });

  it('waits for the exact apply terminal after controller admission crosses the local deadline', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => 'apply_progress_0123456789',
    });
    let finishApply!: () => void;
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'apply-prepared') return;
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'apply-state',
        actionId: decoded.data.actionId,
        state: 'preflight',
      }));
      finishApply = () => {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'result',
          actionId: decoded.data.actionId,
          sourceSnapshotId: 'snapshot_0123456789',
          snapshotId: 'snapshot_after_progress_0123456789',
          snapshotBytes: snapshotBytes('snapshot_after_progress_0123456789'),
          partial: false,
        }));
      };
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const states: string[] = [];
    let settled = false;
    const outcome = bridge.applyPrepared(
      'preview_0123456789',
      (next) => states.push(next.state),
    );
    void outcome.finally(() => {
      settled = true;
    });
    await vi.waitFor(() => expect(states).toEqual(['preflight']));
    await clock().advance(60_000);

    expect(settled).toBe(false);
    expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
    finishApply();
    await expect(outcome).resolves.toMatchObject({
      snapshotId: 'snapshot_after_progress_0123456789',
    });

    disconnect();
    channel.port2.close();
  });

  it('settles once before ACK and safely acknowledges a replay after sync delivery failure', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const actionId = 'apply_ack_replay_0123456789';
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actionId,
    });
    let finishApply!: () => void;
    let admitApply!: () => void;
    const admitted = new Promise<void>((resolve) => {
      admitApply = resolve;
    });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'apply-prepared') return;
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'apply-state',
        actionId,
        state: 'mutating',
      }));
      finishApply = () => {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'result',
          actionId,
          sourceSnapshotId: 'snapshot_before_ack_0123456789',
          snapshotId: 'snapshot_after_ack_0123456789',
          snapshotBytes: snapshotBytes('snapshot_after_ack_0123456789'),
          partial: false,
        }));
      };
      admitApply();
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const events: string[] = [];
    const outcome = bridge.applyPrepared('preview_0123456789').then((result) => {
      events.push('settled');
      return result;
    });
    await admitted;
    vi.spyOn(channel.port1, 'postMessage').mockImplementationOnce(() => {
      throw new TypeError('terminal ACK delivery failed');
    });
    finishApply();

    await expect(outcome).resolves.toMatchObject({
      snapshotId: 'snapshot_after_ack_0123456789',
    });
    expect(events).toEqual(['settled']);
    expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });

    const replayChannel = new MessageChannel();
    const acknowledged = new Promise<void>((resolve) => {
      replayChannel.port2.addEventListener('message', (event) => {
        const decoded = workshopTavernFrameMessageCodec.decode(event.data);
        if (decoded.data.type === 'handshake') {
          replayChannel.port2.postMessage(terminalReady(
            actionId,
            decoded.data.actionId,
          ));
          replayChannel.port2.postMessage(workshopTavernHostMessageCodec.encode({
            source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
            channelId,
            sessionNonce,
            type: 'result',
            actionId,
            sourceSnapshotId: 'snapshot_before_ack_0123456789',
            snapshotId: 'snapshot_after_ack_0123456789',
            snapshotBytes: snapshotBytes('snapshot_after_ack_0123456789'),
            partial: false,
          }));
        } else if (decoded.data.type === 'terminal-ack') {
          events.push('acknowledged');
          resolve();
        }
      });
    });
    replayChannel.port2.start();
    harness.dispatchHostMessage(terminalReady(actionId), [replayChannel.port1]);

    await acknowledged;
    await waitForBridgeStatus(bridge, 'invalidated');
    expect(events).toEqual(['settled', 'acknowledged']);
    expect(bridge.getSnapshot()).toEqual({
      status: 'invalidated',
      reason: 'reloaded',
      dismissible: false,
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('port_messageerror'),
      expect.any(TypeError),
    );

    disconnect();
    channel.port2.close();
    replayChannel.port2.close();
  });

  it('bounds admitted apply recovery when the host never offers terminal replay', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actionId = 'apply_recovery_timeout_0123456789';
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actionId,
    });
    let admitApply!: () => void;
    const admitted = new Promise<void>((resolve) => {
      admitApply = resolve;
    });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
      } else if (decoded.data.type === 'apply-prepared') {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'apply-state',
          actionId,
          state: 'mutating',
        }));
        admitApply();
      }
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const states: string[] = [];
    const outcome = bridge.applyPrepared(
      'preview_0123456789',
      (state) => states.push(state.state),
    ).catch((error: unknown) => error);
    await admitted;
    await vi.waitFor(() => expect(states).toEqual(['mutating']));
    channel.port1.dispatchEvent(new MessageEvent('messageerror'));
    expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
    await clock().advance(4_999);
    expect(bridge.getSnapshot()).toEqual({ status: 'connecting' });
    await clock().advance(1);

    await expect(outcome).resolves.toBeInstanceOf(WorkshopTavernSessionTerminatedError);
    // The apply was already mutating, so its completion is unknown.
    await expect(outcome).resolves.toMatchObject({ interruptedOperation: 'apply' });
    expect(bridge.getSnapshot()).toMatchObject({
      status: 'failed',
      reason: 'controller-incompatible',
      failure: { failureId: expect.any(String) },
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('port_messageerror'),
      expect.objectContaining({ code: 'port-messageerror' }),
    );

    disconnect();
    channel.port2.close();
  });

  it.each([
    ['after a frame port error', (channel: MessageChannel) => {
      channel.port1.dispatchEvent(new MessageEvent('messageerror'));
    }],
    ['in place of the business port', () => undefined],
  ])('sends no business request through a terminal-only port %s', async (_, loseBusinessPort) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actionId = 'apply_terminal_only_0123456789';
    const apply = await startApply(actionId);
    const statuses: string[] = [];
    const reads: Promise<unknown>[] = [];
    const read = () => {
      reads.push(apply.bridge.captureSnapshot().catch((error: unknown) => error));
    };
    apply.bridge.subscribe(() => {
      statuses.push(apply.bridge.getSnapshot().status);
      read();
    });

    loseBusinessPort(apply.channel);
    const replay = offerTerminalReplay(apply.harness, actionId);
    read();
    await replay.acknowledged;

    expect(replay.received).toEqual(['handshake', 'terminal-ack']);
    await expect(apply.outcome).resolves.toMatchObject({
      snapshotId: 'snapshot_replayed_0123456789',
    });
    expect(statuses).toEqual(['connecting', 'invalidated']);
    const unavailable = expect.objectContaining({ operation: 'capture', reason: 'unavailable' });
    await expect(Promise.all(reads)).resolves.toEqual([unavailable, unavailable, unavailable]);

    apply.close();
    replay.close();
  });

  it.each([
    {
      deadline: 'the terminal-recovery deadline',
      admitted: true,
      wait: WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
      reported: { interruptedOperation: 'apply' },
    },
    {
      deadline: 'the operation deadline',
      admitted: false,
      wait: WORKSHOP_TAVERN_OPERATION_TIMEOUT_MS,
      reported: { controllerCode: 'apply-outcome-unknown' },
    },
  ])('acknowledges its terminal after $deadline without settling the apply again', async ({
    admitted,
    wait,
    reported,
  }) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actionId = 'apply_late_terminal_0123456789';
    const apply = await startApply(actionId, admitted);
    // Only an admitted apply waits through terminal recovery after a port error.
    if (admitted) apply.channel.port1.dispatchEvent(new MessageEvent('messageerror'));
    await clock().advance(wait);
    await expect(apply.outcome).resolves.toMatchObject(reported);
    const ended = apply.bridge.getSnapshot();

    const replay = offerTerminalReplay(apply.harness, actionId);
    await replay.acknowledged;

    expect(replay.received).toEqual(['handshake', 'terminal-ack']);
    expect(apply.settlements).toHaveLength(1);
    expect(apply.bridge.getSnapshot()).toBe(ended);

    apply.close();
    replay.close();
  });

  const staleActionId = 'apply_stale_terminal_0123456789';
  it.each([
    { other: 'action', terminalActionId: 'apply_other_0123456789', channelId, sessionNonce },
    { other: 'channel', terminalActionId: staleActionId, channelId: 'channel_other_0123456789', sessionNonce },
    { other: 'session', terminalActionId: staleActionId, channelId, sessionNonce: 'session_other_0123456789' },
  ])('refuses a late terminal offer for another $other', async ({
    terminalActionId,
    channelId: offeredChannelId,
    sessionNonce: offeredSessionNonce,
  }) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const apply = await startApply(staleActionId);
    apply.channel.port1.dispatchEvent(new MessageEvent('messageerror'));
    await clock().advance(WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS);
    const ended = apply.bridge.getSnapshot();
    const stale = new MessageChannel();
    const closeStalePort = vi.spyOn(stale.port1, 'close');
    const handshake = vi.spyOn(stale.port1, 'postMessage');

    apply.harness.dispatch('message', {
      source: apply.harness.parent,
      origin: 'https://tavern.example',
      ports: [stale.port1],
      data: terminalReady(terminalActionId, 'connect_0123456789', {
        channelId: offeredChannelId,
        sessionNonce: offeredSessionNonce,
      }),
    } as unknown as MessageEvent<unknown>);

    expect(closeStalePort).toHaveBeenCalledOnce();
    expect(handshake).not.toHaveBeenCalled();
    expect(apply.bridge.getSnapshot()).toBe(ended);
    expect(apply.settlements).toHaveLength(1);

    apply.close();
    stale.port2.close();
  });

  it('settles the active apply before publishing a deferred session invalidation', async () => {
    const harness = createWindowHarness();
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => 'apply_invalidated_0123456789',
    });
    let finishApply!: () => void;
    let invalidationSent!: () => void;
    const hostInvalidated = new Promise<void>((resolve) => {
      invalidationSent = resolve;
    });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'apply-prepared') return;
      channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'apply-state',
        actionId: decoded.data.actionId,
        state: 'verifying',
      }));
      channel.port2.postMessage(sessionInvalidated('character-changed'));
      channel.port2.postMessage(theme('dark'));
      invalidationSent();
      finishApply = () => {
        channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId,
          sessionNonce,
          type: 'result',
          actionId: decoded.data.actionId,
          sourceSnapshotId: 'snapshot_0123456789',
          snapshotId: 'snapshot_before_invalidation_0123456789',
          snapshotBytes: snapshotBytes('snapshot_before_invalidation_0123456789'),
          partial: false,
        }));
      };
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const events: string[] = [];
    const unsubscribe = bridge.subscribe(() => {
      if (bridge.getSnapshot().status === 'invalidated') {
        events.push('invalidated');
      }
    });
    const outcome = bridge.applyPrepared('preview_0123456789').then((result) => {
      events.push('result');
      return result;
    });
    await hostInvalidated;
    await vi.waitFor(() => {
      expect(bridge.getSnapshot()).toMatchObject({
        status: 'ready',
        theme: 'dark',
      });
    });

    await expect(bridge.captureSnapshot()).rejects.toMatchObject({
      operation: 'capture',
      reason: 'unavailable',
    });

    finishApply();
    await expect(outcome).resolves.toMatchObject({
      snapshotId: 'snapshot_before_invalidation_0123456789',
    });
    await waitForBridgeStatus(bridge, 'invalidated');
    expect(events).toEqual(['result', 'invalidated']);
    expect(bridge.getSnapshot()).toEqual({
      status: 'invalidated',
      reason: 'character-changed',
      dismissible: true,
    });

    unsubscribe();
    disconnect();
    channel.port2.close();
  });

  it('invalidates the whole session when an apply result is unknown at deadline', async () => {
    const harness = createWindowHarness();
    const actions = ['apply_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actions.shift()!,
    });
    let applyActionId: string | null = null;
    let receiveApply!: () => void;
    const applyReceived = new Promise<void>((resolve) => {
      receiveApply = resolve;
    });
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(ready(decoded.data.actionId));
        return;
      }
      if (decoded.data.type !== 'apply-prepared') return;
      applyActionId = decoded.data.actionId;
      receiveApply();
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');

    const states: string[] = [];
    const outcome = bridge.applyPrepared(
      'preview_0123456789',
      (next) => states.push(next.state),
    ).catch((error: unknown) => error);
    await applyReceived;
    await clock().advance(20_000);
    expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
    await clock().advance(39_999);
    expect(bridge.getSnapshot()).toMatchObject({ status: 'ready' });
    await clock().advance(1);
    expect(bridge.getSnapshot()).toMatchObject({ status: 'invalidated' });

    const error = await outcome;
    expect(error).toMatchObject({
      code: 'WORKSHOP_TAVERN_BRIDGE_ACTION_FAILED',
      controllerCode: 'apply-outcome-unknown',
      partial: true,
      hostRelease: 'release-1',
    });
    expect(bridge.getSnapshot()).toEqual({
      status: 'invalidated',
      reason: 'apply-outcome-unknown',
      dismissible: false,
    });
    channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'apply-state',
      actionId: applyActionId!,
      state: 'verifying',
    }));
    channel.port2.postMessage(workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'result',
      actionId: applyActionId!,
      sourceSnapshotId: 'snapshot_0123456789',
      snapshotId: 'snapshot_late_0123456789',
      snapshotBytes: snapshotBytes('snapshot_late_0123456789'),
      partial: false,
    }));
    const lateChannel = new MessageChannel();
    harness.dispatchHostMessage(ready('late_ready_0123456789'), [lateChannel.port1]);
    harness.dispatchHostMessage(modalState(true));
    await clock().advance(0);

    expect(states).toEqual([]);
    expect(bridge.getSnapshot()).toEqual({
      status: 'invalidated',
      reason: 'apply-outcome-unknown',
      dismissible: true,
    });
    await expect(bridge.applyPrepared('preview_retry_0123456789')).rejects
      .toMatchObject({ operation: 'apply', reason: 'unavailable' });
    bridge.dismissModal();
    expect(parentMessageCalls(harness)).toHaveLength(1);

    disconnect();
    channel.port2.close();
    lateChannel.port1.close();
    lateChannel.port2.close();
  });

  it('names its own document in every discovery request', () => {
    const harness = createWindowHarness();
    const requestedDocuments = () => parentMessageCalls(harness, workshopTavernConnectionRequestCodec)
      .map(([message]) => workshopTavernConnectionRequestCodec.decode(message).data.documentId);
    const page = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    page.connect()();
    page.connect()();
    const [first, repeated] = requestedDocuments();
    expect(repeated).toBe(first);

    // A replacement document evaluates its own bridge module.
    const replacement = createWorkshopTavernBridgeClient({ reportingAvailable: false, targetWindow: harness.target, runner: clock().runner });
    replacement.connect()();
    expect(requestedDocuments()[2]).not.toBe(first);
  });

  it('holds one lazy document lease until persisted pagehide', async () => {
    const harness = createWindowHarness();
    vi.stubGlobal('window', harness.target);
    const channel = new MessageChannel();
    try {
      activateBrowserWorkshopTavernBridgeForDocument(false);
      const bridge = getBrowserWorkshopTavernBridgeClient(false);
      const releaseRouteOwner = bridge.connect();
      expect(parentMessageCalls(harness, workshopTavernConnectionRequestCodec)).toEqual([[
        {
          schemaVersion: 1,
          data: {
            source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
            type: 'request-connection',
            documentId: expect.stringMatching(/^document_[0-9a-f]{36}$/u),
          },
        },
        '*',
      ]]);
      startReadyHost(channel);
      harness.dispatchHostMessage(ready(), [channel.port1]);
      await waitForBridgeStatus(bridge, 'ready');

      releaseRouteOwner();
      activateBrowserWorkshopTavernBridgeForDocument(false);

      expect(parentMessageCalls(harness, workshopTavernConnectionRequestCodec)).toHaveLength(1);
      expect(bridge.getSnapshot().status).toBe('ready');
      expect(harness.listenerCount('message')).toBe(1);
      expect(harness.listenerCount('pagehide')).toBe(2);

      harness.dispatch('pagehide', {
        persisted: true,
      } as PageTransitionEvent);

      expect(bridge.getSnapshot()).toEqual({ status: 'unavailable' });
      expect(harness.listenerCount('message')).toBe(0);
      expect(harness.listenerCount('pagehide')).toBe(0);
    } finally {
      channel.port2.close();
      vi.unstubAllGlobals();
    }
  });
});

describe('Workshop Tavern installation maintenance client', () => {
  const inspection = {
    inspectionId: 'inspection_0123456789',
    coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
    currentCard: { displayName: 'Alice', managedHandle: null, ownershipBlocked: false },
    records: [{
      handle: 'record_0123456789',
      worldbookName: 'DaoYuan Workshop · Example',
      nameTruncated: false,
      status: 'orphan',
      reasons: ['unbound'],
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: false, linkingCardCount: 0 },
      installation: null,
      actions: ['bind', 'detach'],
    }],
    omittedRecordCount: 0,
  } as const;

  function maintenanceReady(actionId: string, installationMaintenance: boolean, installationReset = installationMaintenance) {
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
        transferableSnapshots: true,
        pageOwnedChrome: true,
        installationMaintenance,
        ...(installationReset ? { installationReset: true } : {}),
        ...(installationReset ? { installationGlobalReset: true } : {}),
      },
    });
  }

  function host(message: Record<string, unknown>) {
    return workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      ...message,
    } as Parameters<typeof workshopTavernHostMessageCodec.encode>[0]);
  }

  async function connectMaintenanceHost(
    installationMaintenance: boolean,
    respond: (message: ReturnType<typeof workshopTavernFrameMessageCodec.decode>['data'], reply: (data: Record<string, unknown>) => void) => void,
    installationReset = installationMaintenance,
  ) {
    const harness = createWindowHarness();
    const actionIds = ['inspect_0123456789', 'prepare_0123456789', 'apply_0123456789'];
    const { bridge, disconnect, channel } = createBridgeHarness(harness, {
      createActionId: () => actionIds.shift() ?? 'action_extra_0123456789',
    });
    const received: string[] = [];
    channel.port2.addEventListener('message', (event) => {
      const decoded = workshopTavernFrameMessageCodec.decode(event.data);
      received.push(decoded.data.type);
      if (decoded.data.type === 'handshake') {
        channel.port2.postMessage(maintenanceReady(decoded.data.actionId, installationMaintenance, installationReset));
        return;
      }
      respond(decoded.data, (data) => channel.port2.postMessage(host(data)));
    });
    channel.port2.start();
    harness.dispatchHostMessage(ready(), [channel.port1]);
    await waitForBridgeStatus(bridge, 'ready');
    return {
      bridge,
      received,
      close() {
        disconnect();
        channel.port2.close();
      },
    };
  }

  it('withholds maintenance from a host that did not announce it', async () => {
    const connection = await connectMaintenanceHost(false, () => undefined);
    expect(connection.bridge.getSnapshot()).not.toHaveProperty('installationMaintenance');

    const failure = await connection.bridge.inspectInstallations().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopTavernBridgeTransportError);
    expect(failure).toMatchObject({ operation: 'inspect', reason: 'unsupported', hostRelease: 'release-1' });
    expect(failure).not.toHaveProperty('actionId');
    expect(connection.received).toEqual(['handshake']);
    expect(connection.bridge.getSnapshot().status).toBe('ready');
    connection.close();
  });

  it('withholds Reset from an older maintenance host', async () => {
    const connection = await connectMaintenanceHost(true, () => undefined, false);
    expect(connection.bridge.getSnapshot()).not.toHaveProperty('installationReset');

    const failure = await connection.bridge.prepareReset('inspection_0123456789').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopTavernBridgeTransportError);
    expect(failure).toMatchObject({ operation: 'prepare-reset', reason: 'unsupported' });
    expect(connection.received).toEqual(['handshake']);
    connection.close();
  });

  it('notifies cancellation subscribers when the host accepts a cancel', async () => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type === 'cancel') {
        reply({ type: 'failure', actionId: message.actionId, code: 'cancelled', partial: false, evidence: null });
      }
    });
    const cancelled = vi.fn();
    const terminal = vi.fn();
    const unsubscribe = connection.bridge.subscribeCancellations(cancelled);
    connection.bridge.subscribeMutationTerminals(terminal);

    await connection.bridge.cancelPrepared();
    expect(cancelled).toHaveBeenCalledOnce();
    unsubscribe();
    await connection.bridge.cancelPrepared();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(terminal).not.toHaveBeenCalled();
    connection.close();
  });

  it('raises a throwing cancellation listener once and still notifies the others', async () => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type === 'cancel') {
        reply({ type: 'failure', actionId: message.actionId, code: 'cancelled', partial: false, evidence: null });
      }
    });
    const defect = new Error('listener cleanup failed');
    const raised = vi.fn();
    vi.stubGlobal('reportError', raised);
    try {
      const before = vi.fn();
      const after = vi.fn();
      connection.bridge.subscribeCancellations(before);
      connection.bridge.subscribeCancellations(() => { throw defect; });
      connection.bridge.subscribeCancellations(after);

      await connection.bridge.cancelPrepared();

      expect(raised).toHaveBeenCalledExactlyOnceWith(defect);
      expect(before).toHaveBeenCalledOnce();
      expect(after).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      connection.close();
    }
  });

  it('raises a throwing terminal listener once and still notifies and acknowledges the rest', async () => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type !== 'apply-maintenance') return;
      reply({ type: 'failure', actionId: message.actionId, code: 'stale', partial: false, evidence: null });
    });
    const defect = new Error('terminal cleanup failed');
    const raised = vi.fn();
    vi.stubGlobal('reportError', raised);
    try {
      const terminals: unknown[] = [];
      connection.bridge.subscribeMutationTerminals(() => { throw defect; });
      connection.bridge.subscribeMutationTerminals((terminal) => terminals.push(terminal));

      await connection.bridge.applyMaintenance('preview_0123456789', 'c'.repeat(64)).catch(() => undefined);

      expect(raised).toHaveBeenCalledExactlyOnceWith(defect);
      expect(terminals).toEqual([{ kind: 'maintenance', outcome: 'failure' }]);
      await vi.waitFor(() => expect(connection.received.at(-1)).toBe('terminal-ack'));
    } finally {
      vi.unstubAllGlobals();
      connection.close();
    }
  });

  it.each([
    ['cancel', 'busy'],
    ['cancel', 'session-invalid'],
    ['inspect-installations', 'cancelled'],
    ['inspect-installations', 'stale'],
  ] as const)('keeps handles when %s fails with %s', async (type, code) => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type === type) {
        reply({ type: 'failure', actionId: message.actionId, code, partial: false, evidence: null });
      }
    });
    const cancelled = vi.fn();
    connection.bridge.subscribeCancellations(cancelled);

    const action = type === 'cancel' ? connection.bridge.cancelPrepared() : connection.bridge.inspectInstallations();
    await expect(action).rejects.toMatchObject({ controllerCode: code });
    expect(cancelled).not.toHaveBeenCalled();
    connection.close();
  });

  it('inspects, prepares and applies a repair, acknowledging its mutation terminal', async () => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type === 'inspect-installations') {
        reply({ type: 'installations', actionId: message.actionId, inspection });
      } else if (message.type === 'prepare-maintenance') {
        expect(message.repairs).toEqual([{ op: 'bind', handle: 'record_0123456789' }]);
        reply({
          type: 'maintenance-prepared',
          actionId: message.actionId,
          inspectionId: message.inspectionId,
          previewId: 'preview_0123456789',
          planHash: 'c'.repeat(64),
          summary: { bind: 1, unbind: 0, detach: 0, delete: 0 },
        });
      } else if (message.type === 'apply-maintenance') {
        expect(message.planHash).toBe('c'.repeat(64));
        reply({ type: 'apply-state', actionId: message.actionId, state: 'preflight' });
        reply({ type: 'apply-state', actionId: message.actionId, state: 'mutating' });
        reply({
          type: 'maintenance-result',
          actionId: message.actionId,
          previewId: message.previewId,
          inspection: { ...inspection, inspectionId: 'inspection_after_0123456789' },
        });
      }
    });
    expect(connection.bridge.getSnapshot()).toMatchObject({ status: 'ready', installationMaintenance: true });
    const terminals: unknown[] = [];
    connection.bridge.subscribeMutationTerminals((terminal) => terminals.push(terminal));

    await expect(connection.bridge.inspectInstallations()).resolves.toEqual(inspection);
    const prepared = await connection.bridge.prepareMaintenance(
      'inspection_0123456789',
      [{ op: 'bind', handle: 'record_0123456789' }],
    );
    expect(prepared).toEqual({
      inspectionId: 'inspection_0123456789',
      previewId: 'preview_0123456789',
      planHash: 'c'.repeat(64),
      summary: { bind: 1, unbind: 0, detach: 0, delete: 0 },
    });
    const states: string[] = [];
    const result = await connection.bridge.applyMaintenance(
      prepared.previewId,
      prepared.planHash,
      ({ state }) => states.push(state),
    );

    expect(result.inspection.inspectionId).toBe('inspection_after_0123456789');
    expect(states).toEqual(['preflight', 'mutating']);
    expect(terminals).toEqual([{ kind: 'maintenance', outcome: 'result' }]);
    await vi.waitFor(() => expect(connection.received.at(-1)).toBe('terminal-ack'));
    connection.close();
  });

  it('settles a failed repair as a mutation terminal and acknowledges it', async () => {
    const connection = await connectMaintenanceHost(true, (message, reply) => {
      if (message.type !== 'apply-maintenance') return;
      reply({ type: 'apply-state', actionId: message.actionId, state: 'preflight' });
      reply({
        type: 'failure',
        actionId: message.actionId,
        code: 'stale',
        partial: false,
        evidence: null,
      });
    });
    const terminals: unknown[] = [];
    connection.bridge.subscribeMutationTerminals((terminal) => terminals.push(terminal));

    const failure = await connection.bridge.applyMaintenance('preview_0123456789', 'c'.repeat(64))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopTavernBridgeActionError);
    expect(failure).toMatchObject({ controllerCode: 'stale', partial: false });
    expect(terminals).toEqual([{ kind: 'maintenance', outcome: 'failure' }]);
    await vi.waitFor(() => expect(connection.received.at(-1)).toBe('terminal-ack'));
    connection.close();
  });

  it('ends a session with a pending repair as possibly written', async () => {
    const connection = await connectMaintenanceHost(true, () => undefined);
    const outcome = connection.bridge.applyMaintenance('preview_0123456789', 'c'.repeat(64))
      .catch((error: unknown) => error);
    await vi.waitFor(() => expect(connection.received).toContain('apply-maintenance'));

    connection.close();

    const failure = await outcome;
    expect(failure).toBeInstanceOf(WorkshopTavernSessionTerminatedError);
    expect(failure).toMatchObject({ interruptedOperation: 'apply-maintenance' });
  });
});
