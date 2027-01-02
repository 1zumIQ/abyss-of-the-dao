import { resolveEmbedFrameCopy } from '@daoyuan/embed/host/frame-copy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';

import {
  EXTERNAL_AUTH_FRAME_SOURCE,
  decodeExternalAuthHostCapability,
  encodeExternalAuthOpenRequest,
} from '@daoyuan/auth/contracts';
import { directoryControllerUids, directoryUids } from '@daoyuan/card-data/bundles';
import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { getApplauseCharacterById } from '@daoyuan/content/character/registry';
import { injectionId } from '@daoyuan/content/workshop-identity';
import {
  DEFAULT_REGIONAL_PROBE_TIMEOUT_MS, invalidateRegionalAvailability, readCachedRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { REGIONAL_AVAILABILITY_HEADER } from '@daoyuan/embed/protocol/regional-availability';
import * as regionalAvailability from '@daoyuan/embed/host/regional-availability';
import { getHostThemeObserver } from '@daoyuan/embed/protocol/host-theme';
import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernConnectionRequestCodec,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  workshopTavernStartupFailureCodec,
  type WorkshopTavernFailureEvidenceV2,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernStartupFailureReason,
} from '@daoyuan/domain/tavern';
import { workshopDirectoryController, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import {
  WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
  workshopTavernReportingMessageCodec,
} from '@daoyuan/domain/tavern/reporting';

import {
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  type DaoyuanWorkshopRuntime,
} from './contracts';
import * as workshopController from '../controller';
import { registeredCard } from '../controller/__fixtures__/registered-card';
import { inspectManagedWorldbook, inventoryMaps } from '../controller/inventory';
import type { CapturedWorkshopTavernState } from '../adapters';
import {
  createWorkshopTavernControlEntry,
  WORKSHOP_TAVERN_ENTRY_EXTRA_KEY,
  workshopTavernEntryIdentityCodec,
  workshopTavernWorldbookName,
} from '../domain';
import {
  createWorkshopContentRuntime,
  type BuiltinCharacter,
  type WorkshopRuntimeEntity,
} from './content';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index/state-event';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolReplaceString,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { installWorkshopTavernHost as installHostOnRunner } from './host';
import { getHostLifecycle } from './host-lifecycle';
import * as sentryReporter from './sentry-reporter';
import { workshopTavernFailureReporter } from './console-diagnostics';
import { createHostFailureReport } from '../host-operations/report';
import { HOST_READ_TIMEOUT_MS, HOST_WRITE_TIMEOUT_MS, WorkshopTavernHostError } from '../host-operations/errors';
import { tavernText } from '../messages';
import { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';
import { createOwnerHost, jsonResponse } from '../entrypoint/__fixtures__/owner-host';
import { persistedWorldbookEntry } from '../entrypoint/__fixtures__/worldbook-entry';
import { historicalWorkshopRuntimes } from './__fixtures__/historical-runtimes';
import { sentSentryEvent, type SentryDelivery } from './__fixtures__/sentry-delivery';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

const sentryDelivery = vi.hoisted(() => ({ envelopes: [], client: null } as SentryDelivery));

vi.mock('./daoyuan-workshop-sentry.js', async () => {
  const { createSentrySdkFixture } = await import('./__fixtures__/sentry-delivery');
  return createSentrySdkFixture(sentryDelivery);
});

const reportingDsn = 'https://browser@example.ingest.sentry.io/2';

function reportObservedFailure(message: string): void {
  workshopTavernFailureReporter(createHostFailureReport({
    operation: 'message handling', traceId: 'trace_observed', error: new Error(message),
  }));
}

function sentErrorMessages(): string[] {
  return sentryDelivery.envelopes.flatMap(envelope => (
    sentSentryEvent(envelope).exception?.values?.map(({ value }) => value ?? '') ?? []
  ));
}

async function flushSentryDelivery(): Promise<void> {
  await vi.dynamicImportSettled();
  await sentryDelivery.client?.flush(1_000);
}

const enabledBuiltinEntryUids = Array.from({ length: 400 }, (_, uid) => uid);
function runtimeContent(entities: readonly WorkshopRuntimeEntity[]) {
  return {
    binding: { characterId: 'character.png', primary: 'Primary', additional: ['Managed'] },
    entities,
    builtins: new Map<number, BuiltinCharacter>(enabledBuiltinEntryUids.map(uid => [uid, { primaryKeys: [] }])),
    worldbookNames: ['Primary', 'Managed'],
  };
}

/** A card whose directories are all filtered. */
const filtering = { reason: null, affected: [], recovery: null, originals: {} } as const;
const modalId = 'daoyuan-workshop-modal';

/** Every runtime a test installs runs its timers on this virtual clock; time moves only through `clock.advance`. */
let clock: TestRunner;

function installWorkshopTavernHost(
  ...[registration, targetWindow, publicKeyRegistry, sentryDsn]: Parameters<typeof installHostOnRunner>
): ReturnType<typeof installHostOnRunner> {
  return installHostOnRunner(registration, targetWindow, publicKeyRegistry, sentryDsn, { runner: clock.runner });
}

class FakeMessagePort extends EventTarget {
  peer: FakeMessagePort | null = null;
  closed = false;
  readonly transfers: (readonly Transferable[])[] = [];

  postMessage(data: unknown, transfer: readonly Transferable[] = []): void {
    if (this.closed) return;
    this.transfers.push(transfer);
    queueMicrotask(() => {
      if (this.peer?.closed === false) {
        this.peer.dispatchEvent(new MessageEvent('message', { data }));
      }
    });
  }

  start(): void {}

  close(): void {
    this.closed = true;
  }
}

class FakeMessageChannel {
  static readonly instances: FakeMessageChannel[] = [];

  readonly port1 = new FakeMessagePort();
  readonly port2 = new FakeMessagePort();

  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
    FakeMessageChannel.instances.push(this);
  }
}

function resetMessageChannels(): void {
  FakeMessageChannel.instances.splice(0);
}

/** One message the host posted to the Workshop frame, as the page receives it. */
type FrameDelivery = Readonly<{
  message: unknown;
  targetOrigin: string;
  transfer: readonly Transferable[];
}>;

/**
 * The Workshop iframe's window: it keeps every message the host posts to the
 * page, in order, and can refuse the next post like a frame that navigated away.
 */
class FakeFrameWindow {
  readonly delivered: FrameDelivery[] = [];
  #nextPostFailure: { error: unknown } | null = null;

  postMessage(message: unknown, targetOrigin: string, transfer: readonly Transferable[] = []): void {
    const failure = this.#nextPostFailure;
    if (failure !== null) {
      this.#nextPostFailure = null;
      throw failure.error;
    }
    this.delivered.push({ message, targetOrigin, transfer });
  }

  failNextPost(error: unknown): void {
    this.#nextPostFailure = { error };
  }

  /** The Tavern host messages delivered so far, decoded, with what each transferred. */
  hostMessages(): (Readonly<{ data: WorkshopTavernHostMessage; transfer: readonly Transferable[] }>)[] {
    return this.delivered.flatMap(({ message, transfer }) => {
      const decoded = workshopTavernHostMessageCodec.safeDecode(message);
      return decoded.success ? [{ data: decoded.data.data, transfer }] : [];
    });
  }

  /** The decoded host messages of one type delivered so far. */
  hostMessagesOf<Type extends WorkshopTavernHostMessage['type']>(type: Type) {
    return this.hostMessages().flatMap(({ data, transfer }) => (
      data.type === type ? [{ data: data as Extract<WorkshopTavernHostMessage, { type: Type }>, transfer }] : []
    ));
  }

  /** Forgets what was delivered, so a later read sees only newer messages. */
  forgetDelivered(): void {
    this.delivered.splice(0);
  }

  /** The window as a `MessageEvent` source. */
  get asSource(): Window {
    return this as unknown as Window;
  }
}

function stubIframeWindow(iframe: HTMLIFrameElement): FakeFrameWindow {
  const frameWindow = new FakeFrameWindow();
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: frameWindow,
  });
  return frameWindow;
}

function installBridge({
  onStop, captureChatChanged, captureWorldbookChanged, ...capabilities
}: Readonly<Record<string, unknown>> & {
  getCurrentCharacterId?: () => unknown;
  onStop?: () => void;
  captureChatChanged?: (listener: () => void) => void;
  captureWorldbookChanged?: (listener: (name: unknown) => void) => void;
} = {}): void {
  const noArgs = () => undefined;
  Object.assign(window as unknown as Record<string, unknown>, {
    [WORKSHOP_TAVERN_BRIDGE_KEY]: {
      getCurrentCharacterId: () => 'character.png',
      getCurrentCharacterName: () => 'Character',
      getWorldbookNames: () => [],
      getCharWorldbookNames: () => ({ primary: null, additional: [] }),
      getWorldbook: () => [],
      readWorkshopWorldbookSnapshot: () => ({ status: 'absent' }),
      captureWorkshopCharacterRegexes: () => ({
        target: { sessionIndex: 1, avatar: 'character.png' },
        rawRegexes: [],
      }),
      captureWorkshopRegexExecution: () => ({
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      }),
      getWorkshopGlobalRegexes: () => [],
      getWorkshopPresetRegexes: () => [],
      mutateWorkshopCharacterRegexes: noArgs,
      setWorkshopWorldbookEntriesEnabled: noArgs,
      rebindWorkshopCharacterWorldbooks: noArgs,
      createOrReplaceWorldbook: noArgs,
      onChatChanged: (listener: () => void) => {
        captureChatChanged?.(listener);
        return { stop: onStop ?? noArgs };
      },
      ...(captureWorldbookChanged ? {
        onWorldbookChanged: (listener: (name: unknown) => void) => {
          captureWorldbookChanged(listener);
          return { stop: () => captureWorldbookChanged(() => undefined) };
        },
      } : {}),
      ...capabilities,
    },
  });
}

function openWorkshopHost() {
  installBridge();
  const runtime = installWorkshopTavernHost(registration('release-1'));
  runtime.open();
  return runtime;
}

function installTauriHost(): void {
  Object.defineProperty(window, '__TAURITAVERN__', {
    configurable: true,
    value: { abiVersion: 1, invoke: { safeInvoke: vi.fn() } },
  });
}

function workshopExternalAuthStartUrl(): string {
  const url = new URL('/api/auth/discord/start', window.location.origin);
  url.searchParams.set('surface', 'embed');
  url.searchParams.set('mode', 'external');
  url.searchParams.set('returnTo', '/workshop/configurations?tavernSurface=1');
  url.searchParams.set('attemptId', 'a'.repeat(32));
  return url.toString();
}

function registration(releaseId: string) {
  return {
    releaseId,
    channel: 'preview' as const,
    workshopOrigin: window.location.origin,
  };
}

function entryIdFor(value: string): string {
  let hash = 0x811c9dc5;
  for (const character of value) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const suffix = hash.toString(16).padStart(8, '0')
    + value.length.toString(16).padStart(4, '0');
  return `entry_01890d57-02d8-7cc1-98a1-${suffix}`;
}

function runtimeCharacter(
  displayName: string,
  suffix: string,
): WorkshopRuntimeEntity {
  return {
    packageId: 'mod:pub_v1_0123456789abcdef0123456789abcdef.host',
    packageDisplayName: '宿主测试作品',
    version: '1.0.0',
    entryId: entryIdFor(suffix),
    kind: 'character',
    displayName,
    primaryKeys: [],
    worldbookName: 'Managed',
    uid: 3,
    images: [{
      url: `https://images.example/${suffix}.webp`,
      theme: 'default',
      tags: [],
    }],
  };
}

function capturedRuntimeState(character: WorkshopRuntimeEntity): CapturedWorkshopTavernState {
  const installationId = '123e4567-e89b-42d3-a456-426614174000';
  const sha256 = 'a'.repeat(64);
  const name = workshopTavernWorldbookName(installationId);
  const binding = createWorkshopTavernControlEntry('binding', 1, {
    kind: 'character-binding', installationId, characterId: 'character.png',
  });
  const ledger = createWorkshopTavernControlEntry('ledger', 2, {
    kind: 'installation-ledger', installationId, revision: 1,
    registry: { trustDomain: 'preview', generation: '1', indexSha256: sha256 },
    planHash: sha256,
    packages: [{
      packageId: character.packageId, displayName: character.packageDisplayName,
      installationOwnership: 'automatic', version: character.version,
      artifactSha256: sha256, releaseDocumentSha256: sha256,
      entries: [{ entryId: character.entryId, kind: 'character',
        displayName: character.displayName, images: [...character.images] }],
    }],
    replacements: [],
  });
  const entity = { ...binding, uid: 3, name: character.displayName, enabled: true,
    strategy: { ...binding.strategy, keys: [...character.primaryKeys] },
    extra: { [WORKSHOP_TAVERN_ENTRY_EXTRA_KEY]: workshopTavernEntryIdentityCodec.encode({
      packageId: character.packageId, version: character.version,
      artifactSha256: sha256, entryId: character.entryId, kind: 'character',
    }) },
  };
  return {
    characterId: 'character.png', cardName: 'Host fixture',
    bindings: { primary: 'Primary', additional: [name] }, worldbookNames: ['Primary', name],
    ownershipWorldbooks: [{ name, controls: [
      { kind: 'binding', status: 'valid', entry: binding },
      { kind: 'ledger', status: 'valid', entry: ledger },
    ] }],
    worldbooks: [
      { name, entries: [binding, ledger, entity], rawFingerprint: '', unusableItems: [] },
      { name: 'Primary', rawFingerprint: '', unusableItems: [], entries: enabledBuiltinEntryUids.map((uid) => ({
        ...binding, uid, name: 'Builtin character', enabled: true,
      })) },
    ],
    regexes: [], externalRegexes: [], scriptTrees: [], scriptIds: [], unusableItems: [],
    environment: { runtime: null, extensions: [], regexExecution: null, scriptExecution: null },
    coverage: { primaryWorldbook: true, managedWorldbooks: true, characterRegexes: true,
      globalRegexes: true, presetRegexes: true, runtime: false, extensions: false,
      regexExecution: false, characterScripts: false, scriptExecution: false },
  };
}

/**
 * SillyTavern showing a registered card that reads its directories from this
 * runtime, with its Workshop book linked and 桃幽 switched off.
 */
async function injectedCard() {
  const version = '5.7.1';
  const installationId = '123e4567-e89b-42d3-a456-426614174000';
  const managedName = workshopTavernWorldbookName(installationId);
  const sha256 = 'a'.repeat(64);
  const { name: cardName, entries } = await registeredCard(version);
  const host = createOwnerHost();
  host.page.characterName = cardName;
  host.page.bindings = { primary: 'Primary', additional: [managedName] };
  host.page.listedWorldbooks = ['Primary', managedName];
  host.context.extensionSettings = { disabledExtensions: [], character_allowed_regex: [], preset_allowed_regex: {}, regex: [] };
  host.context.characterId = 0;
  host.context.chat = [];
  host.context.getCurrentChatId = () => 'injected-card';
  host.context.extensionPrompts = {};
  host.context.characters = [{ avatar: 'character.png', name: cardName, data: { extensions: { world: 'Primary', regex_scripts: [] } } }];

  const { controllers } = workshopDirectoryController;
  const injectedReads = new Map<number, typeof controllers[number]['reads']>(
    controllers.map(({ entryId, reads }) => [directoryControllerUids[entryId], reads]),
  );
  /** Change what the same two books hold, without a World Info event. */
  function setBooks(change: {
    damaged?: readonly number[];
    originalController?: boolean;
    missingRecord?: boolean;
    taoyouEnabled?: boolean;
    characterDirectory?: Readonly<{ title?: string; content?: string }>;
  } = {}) {
    host.server.worldbooks.set('Primary', {
      entries: Object.fromEntries(entries.map(({ uid, name: comment, content, enabled, strategy: { keys } }) => {
        const reads = change.originalController && uid === directoryControllerUids[controllers[0].entryId]
          ? [] : injectedReads.get(uid) ?? [];
        const edit = uid === directoryUids.characters ? change.characterDirectory : undefined;
        return [uid, persistedWorldbookEntry({
          uid, comment: edit?.title ?? comment, key: keys,
          disable: comment === '人物详情：桃幽' ? !change.taoyouEnabled : !enabled,
          content: change.damaged?.includes(uid) ? 'Local edit'
            : edit?.content ?? reads.reduce((text, { before, after }) => text.replace(before, () => after), content),
        })];
      })),
    });
    const recorded = change.missingRecord ? controllers.slice(0, 1) : controllers;
    const controls = [
      createWorkshopTavernControlEntry('binding', 1, { kind: 'character-binding', installationId, characterId: 'character.png' }),
      createWorkshopTavernControlEntry('ledger', 2, {
        kind: 'installation-ledger', installationId, revision: 1, planHash: sha256, packages: [],
        registry: { trustDomain: 'preview', generation: '1', indexSha256: sha256 },
        replacements: recorded.map(({ entryId }) => ({
          target: { packageId: 'daoyuan.core', entryId }, kind: 'worldbook', ownerVersion: version,
          declarations: [{ packageId: injectionId, version: '1.0.0', entryId }],
        })),
      }),
    ];
    host.server.worldbooks.set(managedName, {
      entries: Object.fromEntries(controls.map(({ uid, name, extra }) => [uid, persistedWorldbookEntry({
        uid, comment: name, disable: true, content: '', extra,
      })])),
    });
  }
  setBooks();
  const original = (kind: WorkshopDirectory) => entries.find(({ uid }) => uid === directoryUids[kind])!.content;

  return {
    host,
    managedName,
    /** The directories as the card wrote them, which the prompt gets while they cannot be filtered. */
    originals: {
      factions: original('factions'), characters: original('characters'), immortalCharacters: original('immortalCharacters'),
    },
    setBooks,
    install: () => {
      Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule));
      return installWorkshopTavernHost(registration('release-1'));
    },
    /** The books requested so far. One complete read of the installation asks for each once. */
    worldbookReads: () => host.requests.flatMap(({ pathname, body }) => (
      pathname === '/api/worldinfo/get' ? [(body as { name: string }).name] : []
    )),
    /** What the card's controllers read during one generation. */
    directories: async ({ directories }: DaoyuanWorkshopRuntime) => {
      const [factions, characters, immortalCharacters] = await Promise.all([
        directories!.factions(), directories!.characters(), directories!.immortalCharacters(),
      ]);
      return { factions, characters, immortalCharacters };
    },
  };
}

/** Controls the verified-readback boundary independently of terminal transport. */
function captureApplyReadbackHooks() {
  const Controller = workshopController.WorkshopTavernController;
  type Options = ConstructorParameters<typeof Controller>[0];
  let options: Options | undefined;
  vi.spyOn(workshopController, 'WorkshopTavernController').mockImplementation(class extends Controller {
    constructor(input: Options) {
      super(input);
      options = input;
    }
  });
  return {
    start: () => options!.onApplyReadbackStarted!(),
    succeed: (state: CapturedWorkshopTavernState) => {
      const { managed } = inspectManagedWorldbook(state);
      return options!.onApplySucceeded!({
        state,
        managedWorldbook: managed,
        inventory: managed === null ? null : inventoryMaps(managed.ledger),
      });
    },
  };
}

async function expectPromisePending(promise: Promise<unknown>): Promise<void> {
  let settled = false;
  void promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await Promise.resolve();
  expect(settled).toBe(false);
}

async function findInstalledLegacySeed(
  characters: DaoyuanWorkshopRuntime['characters'],
  displayName: string,
  acceptTurn: (turn: number) => boolean = () => true,
) {
  for (let turn = 0; turn < 512; turn += 1) {
    if (!acceptTurn(turn)) continue;
    const seed = { coreVersion: '5.3.0', chatId: 'host-refresh', turn };
    if ((await characters.randLegacy(seed))?.includes(displayName)) {
      return seed;
    }
  }
  throw new TypeError(`Installed character is unreachable: ${displayName}`);
}

/**
 * Resolves once the host's end of the port has handled the next message the
 * page sends on it: the host listens first, so this listener runs after it.
 */
function hostHandlesNext(childPort: FakeMessagePort): Promise<void> {
  return new Promise((resolve) => {
    childPort.peer!.addEventListener('message', () => { resolve(); }, { once: true });
  });
}

function sendHandshake(
  childPort: FakeMessagePort,
  offer: Readonly<{ channelId: string; sessionNonce: string; actionId: string }>,
): void {
  childPort.start();
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId: offer.channelId,
    sessionNonce: offer.sessionNonce,
    type: 'handshake',
    actionId: offer.actionId,
    capabilities: { pageOwnedChrome: true },
  }));
}

async function completeHandshake(
  childPort: FakeMessagePort,
  offer: Readonly<{ channelId: string; sessionNonce: string; actionId: string }>,
): Promise<void> {
  const ready = new Promise<void>((resolve) => {
    childPort.addEventListener('message', (event) => {
      const decoded = workshopTavernHostMessageCodec.decode(
        (event as MessageEvent<unknown>).data,
      ).data;
      if (decoded.type === 'ready') resolve();
    });
  });
  sendHandshake(childPort, offer);
  await ready;
}

function readConnectionOffer(frameWindow: FakeFrameWindow) {
  const delivery = frameWindow.delivered.at(-1)!;
  const offer = workshopTavernHostMessageCodec.decode(delivery.message).data;
  if (offer.type !== 'ready') throw new TypeError('Expected offer');
  const [childPort] = delivery.transfer as [FakeMessagePort];
  return { offer, childPort };
}

function findWorkshopFrame() {
  return vi.waitFor(() => screen.getByTitle<HTMLIFrameElement>('DaoYuan Workshop'), { interval: 1 });
}

async function loadOpenModal() {
  const modal = document.getElementById(modalId)!;
  const iframe = await findWorkshopFrame();
  const frameWindow = stubIframeWindow(iframe);
  iframe.dispatchEvent(new Event('load'));
  return { modal, iframe, frameWindow, ...readConnectionOffer(frameWindow) };
}

async function connectOpenModal() {
  const connection = await loadOpenModal();
  await completeHandshake(connection.childPort, connection.offer);
  return connection;
}

async function openMaintenance(runtime: DaoyuanWorkshopRuntime) {
  runtime.open();
  const { modal, childPort, offer } = await connectOpenModal();
  const base = { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: offer.channelId, sessionNonce: offer.sessionNonce } as const;
  const replies: WorkshopTavernHostMessage[] = [];
  childPort.addEventListener('message', (event) => {
    replies.push(workshopTavernHostMessageCodec.decode((event as MessageEvent<unknown>).data).data);
  });
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    ...base, type: 'inspect-installations', actionId: 'action_inspect_0001',
  }));
  const { inspection } = await vi.waitUntil(() => replies.find((reply) => reply.type === 'installations'));
  return { modal, childPort, offer, base, replies, inspection };
}

/** Opens Workshop; the returned function reads the installation as the page's Reread does. */
async function openSnapshots(runtime: DaoyuanWorkshopRuntime) {
  runtime.open();
  const { childPort, offer } = await connectOpenModal();
  let reads = 0;
  return () => {
    const actionId = `action_capture_${String(reads += 1).padStart(4, '0')}`;
    const reply = new Promise<WorkshopTavernHostMessage>((resolve) => {
      childPort.addEventListener('message', (event) => {
        const message = workshopTavernHostMessageCodec.decode((event as MessageEvent<unknown>).data).data;
        if (message.actionId === actionId) resolve(message);
      });
    });
    childPort.postMessage(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: offer.channelId, sessionNonce: offer.sessionNonce,
      type: 'capture-snapshot', actionId,
    }));
    return reply;
  };
}

async function applyOfferedRepairs(
  { childPort, base, replies, inspection }: Awaited<ReturnType<typeof openMaintenance>>,
  op: 'delete' | 'detach',
) {
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    ...base, type: 'prepare-maintenance', actionId: 'action_prepare_0001', inspectionId: inspection.inspectionId,
    repairs: inspection.records.filter(({ actions }) => actions.includes(op)).map(({ handle }) => ({ op, handle })),
  }));
  const { previewId, planHash } = await vi.waitUntil(() => replies.find((reply) => reply.type === 'maintenance-prepared'));
  const terminal = waitForMutationTerminal(childPort);
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    ...base, type: 'apply-maintenance', actionId: 'action_mutating_0123456789', previewId, planHash,
  }));
  return terminal;
}

function dispatchFrameMessage(frameWindow: FakeFrameWindow, data: unknown): void {
  window.dispatchEvent(new MessageEvent('message', {
    data,
    origin: window.location.origin,
    source: frameWindow.asSource,
  }));
}

/** A shipped page's request names no document; a current page names its own. */
function requestConnection(frameWindow: FakeFrameWindow, documentId?: string): void {
  dispatchFrameMessage(frameWindow, workshopTavernConnectionRequestCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    type: 'request-connection',
    ...(documentId === undefined ? {} : { documentId }),
  }));
}

function reportStartupFailure(
  frameWindow: FakeFrameWindow,
  reason: WorkshopTavernStartupFailureReason,
): void {
  dispatchFrameMessage(frameWindow, workshopTavernStartupFailureCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    type: 'startup-failed',
    reason,
  }));
}

function externalAuthCapability(frameWindow: FakeFrameWindow) {
  const capability = frameWindow.delivered
    .map(({ message }) => decodeExternalAuthHostCapability(message))
    .find((message) => message !== null);
  if (!capability) throw new TypeError('Expected external Auth capability');
  return capability;
}

const partialFailureEvidence: WorkshopTavernFailureEvidenceV2 = {
  persistence: {
    status: 'recorded',
    completion: 'partial-confirmed',
    confirmedWriteCount: 1,
    writes: [
      { target: 'character-regexes', outcome: 'confirmed', elapsedMs: 3 },
      { target: 'managed-worldbook', outcome: 'conflict-not-applied', elapsedMs: 2 },
    ],
    omittedWriteCount: 0,
  },
};

function getCloseButton(modal: HTMLElement): HTMLButtonElement {
  return within(modal).getByRole<HTMLButtonElement>('button', { name: tavernText('Close'), hidden: true });
}

/** The undecoded envelope of the next mutation terminal, as a page receives it. */
function nextRawMutationTerminal(childPort: FakeMessagePort): Promise<Readonly<{
  schemaVersion: number;
  data: Readonly<Record<string, unknown>>;
}>> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const raw = (event as MessageEvent<{ schemaVersion: number; data: Record<string, unknown> }>).data;
      if (raw.data.actionId !== 'action_mutating_0123456789') return;
      if (raw.data.type !== 'result' && raw.data.type !== 'failure') return;
      childPort.removeEventListener('message', listener);
      resolve(raw);
    };
    childPort.addEventListener('message', listener);
  });
}

function deferControllerMutation(
  terminal: 'result' | 'partial-failure' | 'maintenance-result' = 'result',
) {
  vi.spyOn(workshopController.WorkshopTavernController.prototype, 'resultWriter')
    .mockReturnValue(() => new Uint8Array([1]));
  let finishMutation: (() => void) | null = null;
  let invalidateSession: (() => void) | null = null;
  const handle = vi.spyOn(
    workshopController.WorkshopTavernController.prototype,
    'handle',
  )
    .mockImplementation(async (input, emit) => {
      const message = input as WorkshopTavernFrameMessage;
      const base = {
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId: message.channelId,
        sessionNonce: message.sessionNonce,
        actionId: message.actionId,
      } as const;
      if (message.type === 'handshake') {
        emit({
          ...base,
          type: 'ready',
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
      } else if (message.type === 'apply-prepared' || message.type === 'apply-maintenance') {
        emit({
          ...base,
          type: 'apply-state',
          state: 'mutating',
        });
        finishMutation = terminal === 'maintenance-result'
          ? () => emit({
              ...base,
              type: 'maintenance-result',
              previewId: 'preview_mutating_0123456789',
              inspection: {
                inspectionId: 'inspection_0123456789',
                coverage: { worldbooksComplete: true, omittedWorldbookCount: 0, characterLinks: 'all-cards' },
                currentCard: { displayName: 'Alice', managedHandle: null, ownershipBlocked: false },
                records: [],
                omittedRecordCount: 0,
              },
            })
          : terminal === 'result'
          ? () => emit({
              ...base,
              type: 'result',
              sourceSnapshotId: 'snapshot_source_0123456789',
              snapshotId: 'snapshot_terminal_0123456789',
              snapshotBytes: new Uint8Array([1]),
              partial: false,
            })
          : () => emit({
              ...base,
              type: 'failure',
              code: 'partial-apply',
              partial: true,
              evidence: partialFailureEvidence,
            });
        invalidateSession = () => emit({
          ...base,
          type: 'session-invalidated',
          actionId: 'action_invalidated_0123456789',
          reason: 'character-changed',
        });
      } else if (message.type === 'cancel') {
        emit({
          ...base,
          type: 'failure',
          code: 'cancelled',
          partial: false,
          evidence: {},
        });
      }
    });

  return {
    handle,
    finishMutation(): void {
      const finish = finishMutation;
      if (!finish) throw new TypeError('Mutation has not started');
      finishMutation = null;
      finish();
    },
    invalidateSession(): void {
      if (!invalidateSession) throw new TypeError('Mutation has not started');
      invalidateSession();
    },
    finishMutationIfPending(): void {
      const finish = finishMutation;
      finishMutation = null;
      finish?.();
    },
  };
}

function beginDeferredMutation(
  childPort: FakeMessagePort,
  offer: Readonly<{ channelId: string; sessionNonce: string }>,
): void {
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId: offer.channelId,
    sessionNonce: offer.sessionNonce,
    type: 'apply-prepared',
    actionId: 'action_mutating_0123456789',
    previewId: 'preview_mutating_0123456789',
  }));
}

function waitForMutationTerminal(
  childPort: FakeMessagePort,
): Promise<Extract<WorkshopTavernHostMessage, {
  type: 'result' | 'maintenance-result' | 'failure';
}>> {
  return new Promise((resolve) => {
    const listener = (event: Event) => {
      const decoded = workshopTavernHostMessageCodec.decode(
        (event as MessageEvent<unknown>).data,
      ).data;
      if (
        (decoded.type !== 'result' && decoded.type !== 'maintenance-result' && decoded.type !== 'failure')
        || decoded.actionId !== 'action_mutating_0123456789'
      ) {
        return;
      }
      childPort.removeEventListener('message', listener);
      resolve(decoded);
    };
    childPort.addEventListener('message', listener);
  });
}

function acknowledgeMutationTerminal(
  childPort: FakeMessagePort,
  offer: Readonly<{ channelId: string; sessionNonce: string }>,
): void {
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId: offer.channelId,
    sessionNonce: offer.sessionNonce,
    type: 'terminal-ack',
    actionId: 'action_mutating_0123456789',
  }));
}

async function connectTerminalReplay(
  frameWindow: FakeFrameWindow,
): Promise<Readonly<{
  childPort: FakeMessagePort;
  offer: Readonly<{ channelId: string; sessionNonce: string }>;
}>> {
  const replay = await vi.waitFor(() => {
    const [delivered] = frameWindow.hostMessagesOf('terminal-ready');
    expect(delivered).toBeDefined();
    return delivered!;
  });
  const offer = replay.data;
  const childPort = (replay.transfer as unknown as FakeMessagePort[])[0]!;
  childPort.start();
  childPort.postMessage(workshopTavernFrameMessageCodec.encode({
    source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
    channelId: offer.channelId,
    sessionNonce: offer.sessionNonce,
    type: 'handshake',
    actionId: offer.actionId,
    capabilities: { pageOwnedChrome: true },
  }));
  return { childPort, offer };
}

beforeEach(() => {
  clock = makeTestRunner();
  vi.stubGlobal('MessageChannel', FakeMessageChannel);
});

afterEach(async () => {
  invalidateRegionalAvailability(window);
  resetMessageChannels();
  const api = (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ] as { uninstall?(): void } | undefined;
  api?.uninstall?.();
  await clock.dispose();
  sentryReporter.configureWorkshopTavernSentryReporter(null, registration('release-1'));
  await sentryDelivery.client?.close(1_000);
  sentryDelivery.envelopes = [];
  sentryDelivery.client = null;
  // A runtime still disposing behind a pending write hides its modal without its ID.
  for (const modal of document.querySelectorAll('.daoyuan-workshop-host-modal')) modal.remove();
  document.getElementById('daoyuan-workshop-host-styles')?.remove();
  document.documentElement.removeAttribute('data-theme');
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_BRIDGE_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    DAOYUAN_WORKSHOP_PUBLIC_API_KEY
  ];
  delete (window as unknown as Record<string, unknown>).DaoYuanWorkshop;
  delete (window as unknown as Record<string, unknown>).workshop;
  Reflect.deleteProperty(window, '__TAURITAVERN__');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Workshop Tavern parent host', () => {
  it.each(['arbitrary command', 'future version', 'invalid plan'] as const)(
    'rejects %s at the message port without invoking Tavern',
    async (invalidInput) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const report = vi.spyOn(sentryReporter, 'reportWorkshopTavernErrorToSentry').mockImplementation(() => undefined);
      const getCurrentCharacterId = vi.fn(() => 'character.png');
      installBridge({ getCurrentCharacterId });
      const api = installWorkshopTavernHost(registration('release-1'));
      api.open();
      const { childPort, offer } = await connectOpenModal();
      getCurrentCharacterId.mockClear();

      const base = {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        actionId: 'action_invalid_0001',
      };
      const data = invalidInput === 'arbitrary command'
        ? { ...base, type: 'run-javascript', sourceCode: 'alert(1)' }
        : invalidInput === 'invalid plan'
          ? {
              ...base,
              type: 'prepare-apply',
              plan: {},
              registrySnapshot: {
                descriptorBytes: new Uint8Array([1]),
                indexBytes: new Uint8Array([2]),
              },
              artifacts: [],
            }
          : { ...base, type: 'capture-snapshot' };
      childPort.postMessage({
        schemaVersion: invalidInput === 'future version' ? 5 : 1,
        data,
      });

      await screen.findByText('frame-message-invalid');
      expect(getCurrentCharacterId).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledWith(expect.objectContaining({
        operation: 'frame message decoding',
        reason: 'schema-invalid',
        error: expect.objectContaining({
          code: 'frame-message-invalid',
          cause: expect.objectContaining({ issues: expect.any(Array) }),
        }),
      }));
      const decoding = report.mock.calls.find(([failure]) => failure.operation === 'frame message decoding')?.[0];
      expect(decoding).not.toHaveProperty('actionId');
      expect(decoding).not.toHaveProperty('diagnostics');
      expect(decoding?.error).not.toHaveProperty('input');
    },
  );

  it('refuses an earlier page\'s plan that changes a Card Regex body as unsupported, before any read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const getCurrentCharacterId = vi.fn(() => 'character.png');
    installBridge({ getCurrentCharacterId });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();
    const { childPort, offer } = await connectOpenModal();
    getCurrentCharacterId.mockClear();
    const replies: WorkshopTavernHostMessage[] = [];
    childPort.addEventListener('message', (event) => {
      replies.push(workshopTavernHostMessageCodec.decode((event as MessageEvent<unknown>).data).data);
    });
    const content = {
      findRegex: '/\\[RANDOM_NPC\\]/u',
      replaceString: 'legacy body',
      trimStrings: [],
      source: { userInput: true, aiOutput: true, slashCommand: false, worldInfo: true, reasoning: false },
      destination: { display: true, prompt: true },
      runOnEdit: false,
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
    };
    const { members, componentIds } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
    const sourceStates = members.map((member, index) => ({
      sourceId: `source_regex_012345678${index}`,
      entryId: member.sourceEntryId,
      componentId: componentIds.legacy,
      sourceIdentity: { id: `123e4567-e89b-42d3-a456-42661417401${index}`, scriptName: `Random pool ${index}` },
      enabled: true,
      content: { ...content, findRegex: `/\\[${member.slot}\\]/u` },
    }));
    const registry = { trustDomain: 'preview', generation: '1', indexSha256: 'c'.repeat(64) } as const;
    // A frame v2 page switching the character pool to the Workshop implementation.
    childPort.postMessage({
      schemaVersion: 2,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'prepare-apply',
        actionId: 'action_unsupported_plan_0001',
        plan: {
          kind: 'source-target', snapshotId: 'snapshot_0123456789', registry, evidence: [],
          source: { componentSelection: null, packages: [], cardRegexes: sourceStates, primaryWorldbooks: [] },
          target: {
            componentSelection: null, packages: [], primaryWorldbooks: [],
            cardRegexes: sourceStates.map((state, index) => ({
              ...state,
              componentId: componentIds.workshop,
              entryId: members[index]!.generatedEntryId,
              content: { ...state.content, replaceString: workshopCharacterPoolReplaceString('5.3.0', index) },
            })),
          },
        },
        registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) },
        artifacts: [],
      },
    });

    const failure = await vi.waitUntil(() => replies.find((reply) => reply.type === 'failure'));
    expect(failure).toMatchObject({
      actionId: 'action_unsupported_plan_0001',
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'plan-validation', field: 'plan', reason: 'plan-unsupported' },
    });
    expect(getCurrentCharacterId).not.toHaveBeenCalled();
    // The connection stays usable: only that action was refused.
    expect(screen.queryByText('frame-message-invalid')).toBeNull();
  });

  it('accepts consent only from the current iframe, exact origin, and current connection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBridge();
    const api = installWorkshopTavernHost(registration('release-1'), window, null, reportingDsn);
    api.open();
    const { frameWindow, offer } = await connectOpenModal();
    const message = workshopTavernReportingMessageCodec.encode({
      source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
      type: 'consent',
      connectionActionId: offer.actionId,
      channelId: offer.channelId,
      sessionNonce: offer.sessionNonce,
      enabled: true,
    });
    window.dispatchEvent(new MessageEvent('message', {
      data: message,
      origin: window.location.origin,
      source: window,
    }));
    window.dispatchEvent(new MessageEvent('message', {
      data: message,
      origin: 'https://foreign.example',
      source: frameWindow.asSource,
    }));
    dispatchFrameMessage(frameWindow, {
      ...message,
      schemaVersion: 2,
    });
    for (const mismatchedIdentity of [
      { connectionActionId: 'connect_stale_12345678' },
      { channelId: 'channel_stale_12345678' },
      { sessionNonce: 'session_stale_12345678' },
    ]) {
      dispatchFrameMessage(frameWindow, workshopTavernReportingMessageCodec.encode({
        ...message.data,
        ...mismatchedIdentity,
      }));
    }
    reportObservedFailure('untrusted consent');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual([]);

    dispatchFrameMessage(frameWindow, message);
    reportObservedFailure('current connection');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual(['current connection']));
    expect(sentSentryEvent(sentryDelivery.envelopes[0]!)).toMatchObject({
      environment: 'preview', release: 'release-1',
    });
    dispatchFrameMessage(frameWindow, workshopTavernReportingMessageCodec.encode({
      ...message.data,
      enabled: false,
    }));
    reportObservedFailure('explicitly revoked');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual(['current connection']);
    dispatchFrameMessage(frameWindow, message);
    window.dispatchEvent(new Event('pagehide'));
    reportObservedFailure('hidden page');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual(['current connection']);

    api.close();
    api.open();
    const next = await connectOpenModal();
    dispatchFrameMessage(frameWindow, message);
    dispatchFrameMessage(next.frameWindow, message);
    reportObservedFailure('stale connection');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual(['current connection']);
    dispatchFrameMessage(next.frameWindow, workshopTavernReportingMessageCodec.encode({
      source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
      type: 'consent',
      connectionActionId: next.offer.actionId,
      channelId: next.offer.channelId,
      sessionNonce: next.offer.sessionNonce,
      enabled: true,
    }));
    reportObservedFailure('new connection');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual([
      'current connection', 'new connection',
    ]));
    api.uninstall();
    window.dispatchEvent(new Event('pagehide'));
    dispatchFrameMessage(next.frameWindow, message);
    reportObservedFailure('uninstalled host');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual(['current connection', 'new connection']);
  });

  it('inherits the host theme for the modal, frame URL, and live session', async () => {
    document.documentElement.dataset.theme = 'light';
    await vi.waitFor(() => expect(getHostThemeObserver(document).getTheme()).toBe('light'));
    installBridge();
    const api = installWorkshopTavernHost(registration('release-1'));

    api.open();
    const modalBeforeConnection = document.getElementById(modalId)!;
    const frameBeforeConnection = await findWorkshopFrame();
    expect(modalBeforeConnection.getAttribute('data-theme')).toBe('light');
    expect(new URL(frameBeforeConnection.src).searchParams.get('theme')).toBe('light');
    expect(new URL(frameBeforeConnection.src).searchParams.get('tavernSurface')).toBe('1');
    expect(new URL(frameBeforeConnection.src).searchParams.get('tavernSafeArea')).toBe('host');

    const { modal, childPort } = await connectOpenModal();
    const receivedThemes: string[] = [];
    childPort.addEventListener('message', (event) => {
      const decoded = workshopTavernHostMessageCodec.decode(
        (event as MessageEvent<unknown>).data,
      ).data;
      if (decoded.type === 'theme') receivedThemes.push(decoded.theme);
    });

    document.documentElement.dataset.theme = 'dark';
    await vi.waitFor(() => {
      expect(modal.getAttribute('data-theme')).toBe('dark');
      expect(receivedThemes).toContain('dark');
    });
  });

  it('opens external Auth only after ready and revokes it with the frame session', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    installTauriHost();
    const api = openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));

    expect(frameWindow.delivered.some(({ message }) => (
      decodeExternalAuthHostCapability(message) !== null
    ))).toBe(false);

    await clock.advance(750);
    const offers = frameWindow.hostMessagesOf('ready');
    expect(offers).toHaveLength(2);
    const { data: offer, transfer } = offers.at(-1)!;
    const childPort = (transfer as unknown as FakeMessagePort[])[0]!;
    await completeHandshake(childPort, offer);

    const capability = externalAuthCapability(frameWindow);
    const href = workshopExternalAuthStartUrl();
    const request = encodeExternalAuthOpenRequest({
      source: EXTERNAL_AUTH_FRAME_SOURCE,
      type: 'open-external-auth',
      bridgeId: capability.bridgeId,
      href,
    });

    dispatchFrameMessage(frameWindow, request);
    expect(open).toHaveBeenCalledWith(href, '_blank');

    api.close();
    expect(modal.querySelector('iframe')).toBeNull();
    dispatchFrameMessage(frameWindow, request);
    expect(open).toHaveBeenCalledOnce();
  });

  it('does not advertise external Auth outside the Tauri host ABI', async () => {
    openWorkshopHost();

    const { frameWindow } = await connectOpenModal();

    expect(frameWindow.delivered.some(({ message }) => (
      decodeExternalAuthHostCapability(message) !== null
    ))).toBe(false);
  });

  it.each(['session invalidation', 'uninstall'] as const)('revokes external Auth during %s while retaining a mutating frame', async (reason) => {
    const controller = deferControllerMutation();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      installTauriHost();
      const api = openWorkshopHost();
      const {
        modal,
        iframe,
        frameWindow,
        childPort,
        offer,
      } = await connectOpenModal();
      const href = workshopExternalAuthStartUrl();
      const request = encodeExternalAuthOpenRequest({
        source: EXTERNAL_AUTH_FRAME_SOURCE,
        type: 'open-external-auth',
        bridgeId: externalAuthCapability(frameWindow).bridgeId,
        href,
      });

      dispatchFrameMessage(frameWindow, request);
      expect(open).toHaveBeenCalledOnce();

      beginDeferredMutation(childPort, offer);
      const closeButton = getCloseButton(modal);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      if (reason === 'session invalidation') {
        controller.invalidateSession();
        await vi.waitFor(() => expect(iframe.hidden).toBe(true));
      } else {
        api.uninstall();
        expect(modal.hidden).toBe(true);
      }
      expect(iframe.isConnected).toBe(true);

      dispatchFrameMessage(frameWindow, request);
      expect(open).toHaveBeenCalledOnce();

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      acknowledgeMutationTerminal(childPort, offer);
      await vi.waitFor(() => expect(iframe.isConnected).toBe(false));
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('opens Workshop through the third-party API', () => {
    installBridge();
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const publicApi = runtime.api;

    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBeUndefined();
    expect(Object.isFrozen(publicApi)).toBe(true);
    expect(Object.entries(publicApi).map(([name, member]) => [name, typeof member]).sort()).toEqual([
      ['getEntry', 'function'], ['getImages', 'function'], ['open', 'function'],
    ]);
    const { open } = publicApi;
    open();

    expect(screen.getByRole('dialog', { name: tavernText('DaoYuan Workshop') })).toBeVisible();
  });

  it('isolates the frame behind compact host recovery until ready', async () => {
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const dialog = within(modal).getByRole('dialog');
    const iframe = await findWorkshopFrame();
    const status = within(modal).getByRole('status');

    expect(dialog.hasAttribute('aria-labelledby')).toBe(false);
    expect(iframe.hidden).toBe(true);
    expect(iframe.hasAttribute('inert')).toBe(true);
    expect(iframe.getAttribute('tabindex')).toBe('-1');
    expect(iframe.getAttribute('allow')?.split('; ')).toEqual([
      'clipboard-write',
      'storage-access',
      'local-network-access',
      'local-network',
      'loopback-network',
    ]);
    expect((status as HTMLElement).hidden).toBe(false);
    expect(modal.querySelector('[aria-label="Service and network status"]')).toBeNull();
  });

  it('accepts a trusted page dismiss request and restores opener focus', async () => {
    installBridge();
    const api = installWorkshopTavernHost(registration('release-1'));
    const opener = document.createElement('button');
    document.body.append(opener);
    try {
      opener.focus();
      api.open();
      const { modal, iframe, frameWindow, offer } = await connectOpenModal();

      expect(iframe.hidden).toBe(false);
      expect(within(modal).getByRole('status', { hidden: true }).hidden)
        .toBe(true);
      const lifecycleMessages = frameWindow.hostMessages().map(({ data }) => data);
      expect(lifecycleMessages).toContainEqual(expect.objectContaining({
        type: 'modal-state',
        actionId: offer.actionId,
        dismissible: true,
      }));

      dispatchFrameMessage(frameWindow, workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'dismiss-modal',
        actionId: offer.actionId,
      }));

      expect(modal.hidden).toBe(true);
      expect(document.activeElement).toBe(opener);
      expect(modal.querySelector('iframe')).toBeNull();
    } finally {
      opener.remove();
    }
  });

  it('keeps every close path disabled until the matching terminal is acknowledged', async () => {
    const controller = deferControllerMutation();
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();
      const dismissEnvelope = workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'dismiss-modal',
        actionId: offer.actionId,
      });

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => {
        expect(frameWindow.hostMessagesOf('modal-state').some(({ data }) => !data.dismissible)).toBe(true);
      });

      dispatchFrameMessage(frameWindow, dismissEnvelope);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      modal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(modal.hidden).toBe(false);

      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'cancel',
        actionId: 'action_cancel_0123456789',
      }));
      await vi.waitFor(() => {
        expect(controller.handle.mock.calls.some(([input]) => (
          (input as WorkshopTavernFrameMessage).type === 'cancel'
        ))).toBe(true);
        expect(frameWindow.hostMessagesOf('modal-state').at(-1)?.data).toMatchObject({ dismissible: false });
      });
      dispatchFrameMessage(frameWindow, dismissEnvelope);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      modal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(modal.hidden).toBe(false);

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      expect(modal.hidden).toBe(false);
      expect(getCloseButton(modal).disabled)
        .toBe(true);
      acknowledgeMutationTerminal(childPort, offer);
      await vi.waitFor(() => {
        expect(frameWindow.hostMessagesOf('modal-state').at(-1)?.data).toMatchObject({ dismissible: true });
      });
      expect(FakeMessageChannel.instances.at(-1)?.port1.transfers)
        .toContainEqual([expect.any(ArrayBuffer)]);
      dispatchFrameMessage(frameWindow, dismissEnvelope);
      expect(modal.hidden).toBe(true);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it.each(['none', 'bridge reload', 'transport failure'] as const)(
    'keeps an acknowledged failure dismissible through %s without releasing its pending writer',
    async (recovery) => {
      const controller = deferControllerMutation('partial-failure');
      let settle!: () => void;
      const settlement = new Promise<void>(resolve => { settle = resolve; });
      vi.spyOn(workshopController.WorkshopTavernController.prototype, 'whenIdle')
        .mockReturnValue(settlement);
      try {
        const runtime = openWorkshopHost();
        const { modal, iframe, childPort, offer } = await connectOpenModal();
        beginDeferredMutation(childPort, offer);
        await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
        const terminal = waitForMutationTerminal(childPort);
        controller.finishMutation();
        await terminal;
        acknowledgeMutationTerminal(childPort, offer);
        acknowledgeMutationTerminal(childPort, offer);
        await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(false));
        const reload = screen.getByText('Reload', { selector: 'button' });
        const channels = FakeMessageChannel.instances.length;
        const transportErrors = recovery === 'transport failure'
          ? vi.spyOn(console, 'error').mockImplementation(() => undefined)
          : null;
        if (recovery === 'bridge reload') {
          installBridge();
          runtime.registerBridge(registration('release-1'));
        } else if (recovery === 'transport failure') {
          FakeMessageChannel.instances.at(-1)!.port1.dispatchEvent(new MessageEvent('messageerror'));
        }
        await clock.advance(1_500);
        expect(getCloseButton(modal)).toBeEnabled();
        expect(reload).toBeDisabled();
        getCloseButton(modal).click();
        expect(modal.hidden).toBe(true);
        expect(iframe.isConnected).toBe(true);
        expect(childPort.peer?.closed).toBe(recovery === 'transport failure');

        runtime.open();
        expect(modal.hidden).toBe(false);
        expect(screen.getByTitle('DaoYuan Workshop')).toBe(iframe);
        expect(FakeMessageChannel.instances).toHaveLength(channels);
        expect(reload).toBeDisabled();

        settle();
        await vi.waitFor(() => expect(reload).toBeEnabled());
        getCloseButton(modal).click();
        expect(modal.hidden).toBe(true);
        expect(iframe.isConnected).toBe(false);
        expect(childPort.peer?.closed).toBe(true);
        if (transportErrors) {
          expect(transportErrors).toHaveBeenCalledOnce();
          expect(transportErrors).toHaveBeenCalledWith(
            expect.stringContaining('Tavern port message transport failed'),
            expect.objectContaining({ message: expect.stringContaining('port-messageerror') }),
          );
        }
      } finally {
        controller.finishMutationIfPending();
        settle();
      }
    },
  );

  it('retains and exactly replays an unacknowledged mutation terminal', async () => {
    const controller = deferControllerMutation();
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();
      const closeButton = getCloseButton(modal);

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      const firstTerminalDelivery = waitForMutationTerminal(childPort);
      controller.finishMutation();
      const firstTerminal = await firstTerminalDelivery;

      expect(closeButton.disabled).toBe(true);
      await clock.advance(750);
      const replay = await connectTerminalReplay(frameWindow);
      const replayedTerminal = await waitForMutationTerminal(replay.childPort);
      expect(replayedTerminal).toEqual(firstTerminal);
      expect(closeButton.disabled).toBe(true);

      acknowledgeMutationTerminal(replay.childPort, replay.offer);
      const reloadButton = within(modal).getByText<HTMLButtonElement>(tavernText('Reload'), { selector: 'button' });
      await vi.waitFor(() => expect(reloadButton.disabled).toBe(false));
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('latches and exactly replays a maintenance terminal until its ACK', async () => {
    const controller = deferControllerMutation('maintenance-result');
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();

      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'apply-maintenance',
        actionId: 'action_mutating_0123456789',
        previewId: 'preview_mutating_0123456789',
        planHash: 'a'.repeat(64),
      }));
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const firstDelivery = waitForMutationTerminal(childPort);
      controller.finishMutation();
      const first = await firstDelivery;
      expect(first.type).toBe('maintenance-result');
      expect(getCloseButton(modal).disabled).toBe(true);

      await clock.advance(750);
      const replay = await connectTerminalReplay(frameWindow);
      expect(await waitForMutationTerminal(replay.childPort)).toEqual(first);
      expect(getCloseButton(modal).disabled).toBe(true);
      acknowledgeMutationTerminal(replay.childPort, replay.offer);
      const reloadButton = within(modal).getByText<HTMLButtonElement>(tavernText('Reload'), { selector: 'button' });
      await vi.waitFor(() => expect(reloadButton.disabled).toBe(false));
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('sends failure evidence in the lowest host message version that holds it', async () => {
    const controller = deferControllerMutation('partial-failure');
    try {
      openWorkshopHost();
      const { modal, childPort, offer } = await connectOpenModal();

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const raw = nextRawMutationTerminal(childPort);
      controller.finishMutation();
      const terminal = await raw;

      // Every page since host v9 reads it; only a named write conflict needs v10.
      expect(terminal.schemaVersion).toBe(9);
      expect(workshopTavernHostMessageCodec.decode(terminal).data).toMatchObject({
        type: 'failure',
        partial: true,
        evidence: partialFailureEvidence,
      });
      acknowledgeMutationTerminal(childPort, offer);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('replays a terminal with its failure evidence', async () => {
    const controller = deferControllerMutation('partial-failure');
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const firstDelivery = nextRawMutationTerminal(childPort);
      controller.finishMutation();
      await firstDelivery;

      await clock.advance(750);
      const replay = await connectTerminalReplay(frameWindow);
      const replayed = await waitForMutationTerminal(replay.childPort);
      expect(replayed).toMatchObject({ type: 'failure', evidence: partialFailureEvidence });
      acknowledgeMutationTerminal(replay.childPort, replay.offer);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('preserves terminal replay when the frame loads before its handshake', async () => {
    const controller = deferControllerMutation();
    try {
      openWorkshopHost();
      const { modal, iframe, frameWindow, childPort, offer } = await connectOpenModal();
      const closeButton = getCloseButton(modal);

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      const firstTerminalDelivery = waitForMutationTerminal(childPort);
      controller.finishMutation();
      const firstTerminal = await firstTerminalDelivery;

      frameWindow.forgetDelivered();
      await clock.advance(750);
      await vi.waitFor(() => {
        expect(frameWindow.hostMessagesOf('terminal-ready')).not.toEqual([]);
      });

      const frameErrors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      iframe.dispatchEvent(new Event('load'));
      frameWindow.forgetDelivered();
      await clock.advance(750);

      const replay = await connectTerminalReplay(frameWindow);
      const replayedTerminal = await waitForMutationTerminal(replay.childPort);
      expect(replayedTerminal).toEqual(firstTerminal);
      acknowledgeMutationTerminal(replay.childPort, replay.offer);
      expect(frameErrors).toHaveBeenCalledOnce();
      expect(frameErrors).toHaveBeenCalledWith(
        expect.stringContaining('Tavern frame loading failed'),
        expect.objectContaining({ message: expect.stringContaining('frame-load-invalid') }),
      );
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('keeps delivering a terminal when a page reads through its replay port', async () => {
    const controller = deferControllerMutation();
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const firstDelivery = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await firstDelivery;
      await clock.advance(750);

      const replay = await connectTerminalReplay(frameWindow);
      const replayed = waitForMutationTerminal(replay.childPort);
      // A shipped page reports ready on terminal-ready, so it may read at once.
      replay.childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: replay.offer.channelId,
        sessionNonce: replay.offer.sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_capture_0123456789',
      }));
      await replayed;
      acknowledgeMutationTerminal(replay.childPort, replay.offer);

      await vi.waitFor(() => {
        expect(screen.getByRole('button', { name: tavernText('Reload') })).toBeEnabled();
      });
      expect(frameWindow.hostMessagesOf('terminal-ready')).toHaveLength(1);
      expect(controller.handle.mock.calls.map(([input]) => (input as WorkshopTavernFrameMessage).type))
        .not.toContain('capture-snapshot');
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('releases its writer on a late matching ACK without starting another', async () => {
    const controller = deferControllerMutation();
    try {
      openWorkshopHost();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      // The page dropped its port after an error and stopped waiting.
      childPort.close();
      await clock.advance(WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS);
      controller.finishMutation();
      await clock.advance(3 * 750);
      frameWindow.forgetDelivered();
      await clock.advance(750);

      const replay = await connectTerminalReplay(frameWindow);
      await waitForMutationTerminal(replay.childPort);
      const staleAckHandled = hostHandlesNext(replay.childPort);
      replay.childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: replay.offer.channelId,
        sessionNonce: replay.offer.sessionNonce,
        type: 'terminal-ack',
        actionId: 'action_stale_0123456789',
      }));
      await staleAckHandled;
      const reload = screen.getByRole('button', { name: tavernText('Reload') });
      expect(reload).toBeDisabled();
      acknowledgeMutationTerminal(replay.childPort, replay.offer);

      await vi.waitFor(() => expect(reload).toBeEnabled());
      expect(getCloseButton(modal)).toBeEnabled();
      expect(controller.handle.mock.calls.filter(([input]) => (
        (input as WorkshopTavernFrameMessage).type === 'apply-prepared'
      ))).toHaveLength(1);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('keeps invalidated-session recovery locked until the terminal ACK', async () => {
    const controller = deferControllerMutation();
    try {
      const api = openWorkshopHost();
      const { modal, childPort, offer } = await connectOpenModal();
      const closeButton = getCloseButton(modal);
      const reloadButton = within(modal).getByText<HTMLButtonElement>(tavernText('Reload'), { selector: 'button' });

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      controller.invalidateSession();
      await vi.waitFor(() => {
        expect(reloadButton.hidden).toBe(false);
        expect(reloadButton.disabled).toBe(true);
      });

      reloadButton.click();
      api.close();
      expect(modal.hidden).toBe(false);
      expect(document.getElementById(modalId)).not.toBeNull();
      expect(reloadButton.disabled).toBe(true);

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      expect(reloadButton.disabled).toBe(true);
      acknowledgeMutationTerminal(childPort, offer);
      await vi.waitFor(() => expect(reloadButton.disabled).toBe(false));
      reloadButton.click();
      expect(reloadButton.hidden).toBe(true);
      expect(within(modal).getByRole('status', { hidden: true }).hidden)
        .toBe(false);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('defers hot reload and transport recovery until the mutation settles', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const controller = deferControllerMutation();
    try {
      const api = openWorkshopHost();
      const {
        modal,
        frameWindow: originalFrameWindow,
        childPort,
        offer,
      } = await connectOpenModal();
      const closeButton = getCloseButton(modal);
      const reloadButton = within(modal).getByText<HTMLButtonElement>(tavernText('Reload'), { selector: 'button' });

      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      installBridge();
      api.registerBridge(registration('release-1'));
      FakeMessageChannel.instances[0]!.port1.dispatchEvent(
        new MessageEvent('messageerror'),
      );
      FakeMessageChannel.instances[0]!.port1.dispatchEvent(
        new MessageEvent('messageerror'),
      );
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('port message transport'),
        expect.any(Error),
      );
      expect(consoleError.mock.calls.filter(
        ([label]) => typeof label === 'string'
          && label.includes('port message transport'),
      )).toHaveLength(1);

      await vi.waitFor(() => {
        expect(reloadButton.hidden).toBe(false);
        expect(reloadButton.disabled).toBe(true);
      });
      reloadButton.click();
      expect(document.getElementById(modalId)).not.toBeNull();

      controller.finishMutation();
      // The settled terminal is replayed in a later task, not inside its delivery.
      expect(originalFrameWindow.hostMessagesOf('terminal-ready')).toEqual([]);
      await clock.advance('1 milli');
      const replay = await connectTerminalReplay(originalFrameWindow);
      await waitForMutationTerminal(replay.childPort);
      acknowledgeMutationTerminal(replay.childPort, replay.offer);
      await vi.waitFor(() => expect(reloadButton.disabled).toBe(false));
      reloadButton.click();
      const reloadedFrame = await findWorkshopFrame();
      const frameWindow = stubIframeWindow(reloadedFrame);
      reloadedFrame.dispatchEvent(new Event('load'));
      const nextOffer = workshopTavernHostMessageCodec.decode(frameWindow.delivered[0]!.message).data;
      expect(nextOffer).toMatchObject({
        type: 'ready',
        releaseId: 'release-1',
        generation: 2,
      });
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('retries missed legacy offers until a late listener can connect', async () => {
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));

    expect(iframe.hidden).toBe(true);
    expect(FakeMessageChannel.instances).toHaveLength(1);

    await clock.advance(6_000);

    expect(FakeMessageChannel.instances.length).toBeGreaterThan(1);
    const offers = frameWindow.hostMessagesOf('ready');
    const firstOffer = offers[0]!.data;
    const { data: decodedOffer, transfer: transferred } = offers.at(-1)!;
    expect(decodedOffer.actionId).not.toBe(firstOffer.actionId);
    expect(decodedOffer.channelId).not.toBe(firstOffer.channelId);
    expect(decodedOffer.sessionNonce).not.toBe(firstOffer.sessionNonce);
    expect(FakeMessageChannel.instances[0].port1.closed).toBe(true);
    expect(iframe.hidden).toBe(true);

    const childPort = (transferred as unknown as FakeMessagePort[])[0]!;
    await completeHandshake(childPort, decodedOffer);
    expect(iframe.hidden).toBe(false);
    expect(iframe.hasAttribute('inert')).toBe(false);
    expect(within(modal).getByRole('status', { hidden: true }).hidden)
      .toBe(true);
  });

  it('restarts the unconfirmed offer when the frame document loads', async () => {
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));
    iframe.dispatchEvent(new Event('load'));

    expect(FakeMessageChannel.instances).toHaveLength(2);
    expect(FakeMessageChannel.instances[0]!.port1.closed).toBe(true);
    expect(modal.querySelector('iframe')).toBe(iframe);

    const { offer, childPort } = readConnectionOffer(frameWindow);
    await completeHandshake(childPort, offer);
    expect(iframe.hidden).toBe(false);
    expect(iframe.hasAttribute('inert')).toBe(false);
  });

  it.each([
    ['a shipped page', undefined],
    ['a current page', 'document_0123456789'],
  ] as const)('latches a pre-load request of %s and preserves its port through slow and duplicate requests', async (_page, documentId) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    requestConnection(frameWindow, documentId);
    iframe.dispatchEvent(new Event('load'));
    const { offer, childPort } = readConnectionOffer(frameWindow);

    await clock.advance(6_100);
    requestConnection(frameWindow, documentId);
    await completeHandshake(childPort, offer);
    expect(frameWindow.hostMessagesOf('ready')).toHaveLength(1);
    expect(screen.getByTitle('DaoYuan Workshop')).toBeVisible();
  });

  // A same-origin replacement before load keeps the frame window, so the
  // offer made at load can reach the replacement before it listens.
  it('offers again to a document that replaced the pre-load requester', async () => {
    openWorkshopHost();
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    requestConnection(frameWindow, 'document_replaced_0123');
    iframe.dispatchEvent(new Event('load'));
    const missed = readConnectionOffer(frameWindow);

    await clock.advance(1_000);
    requestConnection(frameWindow, 'document_final_0123456');
    const { offer, childPort } = readConnectionOffer(frameWindow);
    expect(offer.actionId).not.toBe(missed.offer.actionId);
    expect(FakeMessageChannel.instances[0]!.port1.closed).toBe(true);
    await completeHandshake(childPort, offer);
    expect(iframe).toBeVisible();
  });

  it('immediately answers a late listener request without waiting for the next legacy offer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const { iframe, frameWindow } = await loadOpenModal();
    await clock.advance(4_750);
    requestConnection(frameWindow);
    const { offer, childPort } = readConnectionOffer(frameWindow);
    await clock.advance(1_100);
    await completeHandshake(childPort, offer);
    expect(iframe).toBeVisible();
  });

  it.each([
    ['a repeated request', 'document_0123456789'],
    ['a replacement document', 'document_9876543210'],
  ] as const)('bounds a requested handshake without letting %s renew startup', async (_request, laterDocumentId) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const { frameWindow } = await loadOpenModal();
    requestConnection(frameWindow, 'document_0123456789');
    await clock.advance(19_999);
    requestConnection(frameWindow, laterDocumentId);
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    await clock.advance(1);
    expect(screen.queryByTitle('DaoYuan Workshop')).toBeNull();
    expect(screen.getByRole('dialog')).toHaveTextContent('frame startup');
  });

  it.each(['source', 'origin'] as const)('ignores a connection request with the wrong %s', async (mismatch) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const { iframe, frameWindow, offer: firstOffer } = await loadOpenModal();
    window.dispatchEvent(new MessageEvent('message', {
      source: mismatch === 'source' ? window : frameWindow.asSource,
      origin: mismatch === 'origin' ? 'https://other.example' : window.location.origin,
      data: workshopTavernConnectionRequestCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        type: 'request-connection',
      }),
    }));
    expect(readConnectionOffer(frameWindow).offer).toEqual(firstOffer);
    await clock.advance(6_000);
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    const { offer, childPort } = readConnectionOffer(frameWindow);
    await completeHandshake(childPort, offer);
    expect(iframe).toBeVisible();
  });

  it.each([
    ['bridge-unavailable', "Workshop did not finish loading. Check your connection, then reload."],
    ['bridge-activation-failed', "Workshop loaded but could not start its Tavern connection. Please reload."],
  ] as const)('offers a reload as soon as the loaded frame reports %s', async (reason, message) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const { frameWindow } = await loadOpenModal();

    reportStartupFailure(frameWindow, reason);

    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('status')).toHaveTextContent(tavernText(message));
    expect(dialog).toHaveTextContent('frame-startup-failed');
    expect(dialog).toHaveTextContent('frame startup');
    expect(dialog).toHaveTextContent(reason);
    expect(screen.getByRole('button', { name: tavernText("Reload") })).toBeVisible();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('frame startup'),
      expect.objectContaining({ code: 'frame-startup-failed' }),
    );
  });

  it('applies a startup failure reported before load once the frame loads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    reportStartupFailure(frameWindow, 'bridge-unavailable');
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);

    iframe.dispatchEvent(new Event('load'));

    expect(screen.getByRole('dialog')).toHaveTextContent('frame-startup-failed');
    expect(frameWindow.hostMessagesOf('ready')).toEqual([]);
  });

  it('connects a newer document that requested after an earlier document reported a startup failure', async () => {
    openWorkshopHost();
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    reportStartupFailure(frameWindow, 'bridge-unavailable');
    requestConnection(frameWindow, 'document_0123456789');
    iframe.dispatchEvent(new Event('load'));

    const { offer, childPort } = readConnectionOffer(frameWindow);
    await completeHandshake(childPort, offer);
    expect(iframe).toBeVisible();
  });

  it.each(['source', 'origin'] as const)('ignores a startup failure with the wrong %s', async (mismatch) => {
    openWorkshopHost();
    const { iframe, frameWindow, offer, childPort } = await loadOpenModal();
    window.dispatchEvent(new MessageEvent('message', {
      source: mismatch === 'source' ? window : frameWindow.asSource,
      origin: mismatch === 'origin' ? 'https://other.example' : window.location.origin,
      data: workshopTavernStartupFailureCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        type: 'startup-failed',
        reason: 'bridge-unavailable',
      }),
    }));
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    await completeHandshake(childPort, offer);
    expect(iframe).toBeVisible();
  });

  it('keeps a connected frame when a startup failure arrives after its handshake', async () => {
    openWorkshopHost();
    const { iframe, frameWindow } = await connectOpenModal();

    reportStartupFailure(frameWindow, 'bridge-activation-failed');

    expect(iframe).toBeVisible();
    expect(screen.getByRole('dialog')).not.toHaveTextContent('frame-startup-failed');
  });

  it('allows a cold frame load to complete before starting the connection deadline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const modal = document.getElementById(modalId)!;

    await clock.advance(6_000);
    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).not.toBeNull();

    const { iframe } = await connectOpenModal();
    expect(iframe.hidden).toBe(false);
    await clock.advance(20_000);
    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBe(iframe);
    expect(iframe.hidden).toBe(false);
  });

  it('bounds a frame that never loads by the navigation deadline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const modal = document.getElementById(modalId)!;

    await clock.advance(19_999);
    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).not.toBeNull();
    await clock.advance(1);
    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    expect(modal.textContent).toContain('connection-timeout');
    expect(modal.textContent).toContain('frame loading');
  });

  it('does not extend startup when an unconfirmed frame loads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    openWorkshopHost();
    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));

    await clock.advance(19_000);
    iframe.dispatchEvent(new Event('load'));
    await clock.advance(1_000);
    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    expect(modal.textContent).toContain('connection-timeout');
    expect(modal.textContent).toContain('frame startup');
  });

  it('bounds bridge startup and releases an unconfirmed frame', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));

    await clock.advance(20_000);

    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    expect(modal.textContent).toContain('connection-timeout');
    expect(modal.textContent).toContain('frame startup');
    expect(modal.textContent).toContain(
      'WorkshopTavernRuntimeError: Workshop Tavern runtime failed: connection-timeout',
    );
    expect(modal.textContent).toContain(window.navigator.userAgent);
    const statusFrame = modal.querySelector<HTMLIFrameElement>(
      'iframe[title="DaoYuan service status"]',
    );
    const ipCheck = modal.querySelector<HTMLImageElement>(`img[alt="${resolveEmbedFrameCopy(document.documentElement.lang).ipCheckAlt}"]`);
    expect(statusFrame?.src).toBe(
      'https://status.daoyuan.mayuworld.com/badge?theme=light',
    );
    expect(statusFrame?.getAttribute('sandbox')).not.toContain('allow-scripts');
    expect(ipCheck?.src).toBe('https://check-ip.mayuworld.com/');
    within(modal).getByRole<HTMLButtonElement>('button', { name: tavernText('Reload') });
    expect(FakeMessageChannel.instances.every(
      (channel) => channel.port1.closed,
    )).toBe(true);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('frame startup'),
      expect.objectContaining({ code: 'connection-timeout' }),
    );
    expect(consoleError.mock.calls.filter(
      ([label]) => typeof label === 'string'
          && label.includes('frame startup'),
    )).toHaveLength(1);
  });

  it('shows the failure ID its Console line printed and copies its stage and reason', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      openWorkshopHost();
      const modal = document.getElementById(modalId)!;
      const iframe = await findWorkshopFrame();
      stubIframeWindow(iframe);
      iframe.dispatchEvent(new Event('load'));
      await clock.advance(20_000);

      const logged = consoleError.mock.calls.map(([label]) => String(label)).find((label) => label.includes('frame startup'));
      const trace = /\[trace=([0-9a-f]{32})\]/u.exec(logged ?? '')?.[1];
      expect(within(modal).getByText(tavernText('Failure ID'))).toBeVisible();
      expect(within(modal).getByText(trace!)).toBeVisible();

      // The live region is rendered empty before the first copy, so its first message is announced.
      const liveRegion = modal.querySelector('.daoyuan-workshop-host-copy-status')!;
      expect(liveRegion).toHaveAttribute('aria-live', 'polite');
      expect(liveRegion).not.toHaveAttribute('hidden');
      expect(liveRegion).toBeEmptyDOMElement();
      const announced: string[] = [];
      new MutationObserver(() => announced.push(liveRegion.textContent ?? ''))
        .observe(liveRegion, { childList: true, characterData: true, subtree: true });
      const copyButton = within(modal).getByRole('button', { name: tavernText('Copy details') });
      copyButton.click();
      await vi.waitFor(() => expect(liveRegion).toHaveTextContent(tavernText('Details copied.')));
      // A repeat clears the region before writing it again, so the same message is announced again.
      copyButton.click();
      await vi.waitFor(() => expect(announced.filter((text) => text !== '')).toHaveLength(2));
      expect(announced.at(-2)).toBe('');
      expect(liveRegion).toHaveTextContent(tavernText('Details copied.'));
      expect(String(writeText.mock.calls[0]?.[0]).split('\n')).toEqual(expect.arrayContaining([
        `Diagnostic ID: ${trace}`,
        'Operation: frame_startup',
        'Code: connection-timeout',
        'Release: release-1',
      ]));
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('reports the original iframe error event before connection recovery', async () => {
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameError = new Event('error');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    iframe.dispatchEvent(frameError);

    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    expect(modal.textContent).toContain('runtime-error');
    expect(modal.textContent).toContain('frame loading');
    expect(modal.textContent).toContain('Event: error');
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('frame loading'),
      frameError,
    );
  });

  it('removes diagnostic resources on reload and dismissal after connection failure', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const api = openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    await clock.advance(20_000);
    const diagnostics = modal.querySelector<HTMLElement>(
      '[aria-label="Service and network status"]',
    )!;
    expect(diagnostics).toBeVisible();

    const reload = within(modal).getByRole<HTMLButtonElement>('button', { name: tavernText('Reload') });
    reload.click();
    expect(diagnostics).not.toBeInTheDocument();
    expect(await findWorkshopFrame()).toBeInTheDocument();

    await clock.advance(20_000);
    expect(screen.getByLabelText('Service and network status')).toBeVisible();
    api.close();
    expect(modal.querySelector('iframe, img')).toBeNull();
    expect(consoleError.mock.calls.filter(
      ([label]) => typeof label === 'string'
        && label.includes('frame loading'),
    )).toHaveLength(2);
  });

  // The CDN marker sees the CDN request's egress; Workshop may see another one.
  it('shares a pending marker check and still opens Workshop when only the CDN marker is restricted', async () => {
    const workshopOrigin = 'https://daoyuan.mayuworld.com';
    let finish!: (value: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal('fetch', fetch);
    installBridge();
    const runtime = installWorkshopTavernHost({ ...registration('release-1'), workshopOrigin });
    runtime.open();
    runtime.api.open();
    expect(document.querySelector('iframe, img')).toBeNull();
    finish(new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'restricted' } }));
    const frame = await findWorkshopFrame();
    expect(new URL(frame.src).origin).toBe(workshopOrigin);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(tavernText('Workshop is unavailable in your region.'))).toBeNull();
  });

  it('keeps Workshop\'s own regional denial for a later open until an explicit reload', async () => {
    const workshopOrigin = 'https://daoyuan.mayuworld.com';
    const fetch = vi.fn(async () => new Response(null, { headers: { [REGIONAL_AVAILABILITY_HEADER]: 'available' } }));
    vi.stubGlobal('fetch', fetch);
    installBridge();
    const runtime = installWorkshopTavernHost({ ...registration('release-1'), workshopOrigin });
    runtime.open();
    const frameWindow = stubIframeWindow(await findWorkshopFrame());
    window.dispatchEvent(new MessageEvent('message', {
      origin: workshopOrigin, source: frameWindow.asSource,
      data: { schemaVersion: 1, data: { source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route: 'workshop-configurations' } },
    }));
    runtime.close();
    runtime.open();
    expect(await screen.findByText(tavernText('Workshop is unavailable in your region.'))).toBeVisible();
    expect(document.querySelector('iframe, img')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    screen.getByRole('button', { name: tavernText('Reload') }).click();
    expect(await findWorkshopFrame()).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('cancels a dismissed probe and bounds an unknown network attempt', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise<Response>(() => undefined);
    }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBridge();
    const runtime = installWorkshopTavernHost({ ...registration('release-1'), workshopOrigin: 'https://daoyuan.mayuworld.com' });
    runtime.open();
    runtime.close();
    expect(signals[0]?.aborted).toBe(true);
    await clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
    expect(document.querySelector('iframe')).toBeNull();
    runtime.open();
    expect(document.querySelector('iframe')).toBeNull();
    await clock.advance(DEFAULT_REGIONAL_PROBE_TIMEOUT_MS);
    expect(await findWorkshopFrame()).toBeInTheDocument();
    await clock.advance(20_000);
    expect(screen.getByLabelText('Service and network status')).toBeVisible();
    runtime.close();
    expect(document.querySelector('iframe, img')).toBeNull();
  });

  it('accepts a pre-ready denial only from its own frame, origin and route, and stops offers', async () => {
    const runtime = openWorkshopHost();
    const { frameWindow } = await loadOpenModal();
    const message = {
      schemaVersion: 1,
      data: { source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route: 'workshop-configurations' },
    };
    window.dispatchEvent(new MessageEvent('message', { source: window, origin: location.origin, data: message }));
    window.dispatchEvent(new MessageEvent('message', { source: frameWindow.asSource, origin: 'https://other.example', data: message }));
    dispatchFrameMessage(frameWindow, { ...message, data: { ...message.data, route: 'opening-presets' } });
    expect(screen.getByTitle('DaoYuan Workshop')).toBeInTheDocument();
    runtime.open();
    expect(FakeMessageChannel.instances).toHaveLength(1);
    dispatchFrameMessage(frameWindow, message);
    expect(readCachedRegionalAvailability(window, location.origin)?.state).toBe('restricted');
    expect(screen.getByText(/unavailable in your region/i)).toBeVisible();
    await clock.advance(20_000);
    expect(FakeMessageChannel.instances).toHaveLength(1);
    expect(document.querySelector('iframe, img')).toBeNull();
    screen.getByRole('button', { name: tavernText('Reload') }).click();
    expect(await findWorkshopFrame()).toBeInTheDocument();
  });

  it('reports an undefined session-offer failure before connection recovery', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    openWorkshopHost();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    frameWindow.failNextPost(undefined);
    iframe.dispatchEvent(new Event('load'));

    expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    expect(modal.textContent).toContain('runtime-error');
    expect(modal.textContent).toContain('session offer delivery');
    expect(modal.textContent).toContain('undefined');
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('session offer delivery'),
      undefined,
    );
  });

  it('reports a lifecycle subscription exception before connection recovery', async () => {
    const lifecycleError = new Error('lifecycle subscription failure', {
      cause: new TypeError('bridge callback exploded'),
    });
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    installBridge({ captureChatChanged: () => { throw lifecycleError; } });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();

    const modal = document.getElementById(modalId)!;
    const iframe = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(iframe);
    iframe.dispatchEvent(new Event('load'));
    const { offer, childPort } = readConnectionOffer(frameWindow);
    childPort.start();
    childPort.postMessage(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId: offer.channelId,
      sessionNonce: offer.sessionNonce,
      type: 'handshake',
      actionId: offer.actionId,
      capabilities: { pageOwnedChrome: true },
    }));

    await vi.waitFor(() => {
      expect(within(modal).queryByTitle(tavernText('DaoYuan Workshop'))).toBeNull();
    });
    expect(modal.textContent).toContain('runtime-error');
    expect(modal.textContent).toContain('lifecycle subscription');
    expect(modal.textContent).toContain(
      'Error: lifecycle subscription failure\nCaused by: TypeError: bridge callback exploded',
    );
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('lifecycle subscription'),
      lifecycleError,
    );
  });

  it('gives a late handshake its own controller-ready budget without replacing its port', async () => {
    let resolveCharacter!: (value: string) => void;
    const character = new Promise<string>((resolve) => {
      resolveCharacter = resolve;
    });
    installBridge({ getCurrentCharacterId: () => character });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();

    const { modal, iframe, frameWindow } = await loadOpenModal();
    await clock.advance(19_000);
    const { childPort, offer } = readConnectionOffer(frameWindow);
    const handshakeHandled = hostHandlesNext(childPort);
    sendHandshake(childPort, offer);
    await handshakeHandled;

    await clock.advance(2_000);

    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    // The legacy handshake can win the race with listener-ready discovery.
    requestConnection(frameWindow);

    resolveCharacter('character.png');
    await vi.waitFor(() => { expect(iframe.hidden).toBe(false); });
    // Ready disarms the connection deadline: time past it changes nothing.
    await clock.advance(WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS);

    expect(iframe.hidden).toBe(false);
    expect(iframe.hasAttribute('inert')).toBe(false);
    expect(within(modal).getByRole('status', { hidden: true }).hidden)
      .toBe(true);
    expect(modal).not.toHaveTextContent('connection-timeout');
  });

  it('bounds controller readiness after receiving the handshake', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBridge({ getCurrentCharacterId: () => new Promise<string>(() => undefined) });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();
    const { modal, childPort, offer } = await loadOpenModal();
    const handshakeHandled = hostHandlesNext(childPort);
    sendHandshake(childPort, offer);
    await handshakeHandled;

    await clock.advance(4_999);
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    await clock.advance(1);
    expect(screen.queryByTitle('DaoYuan Workshop')).toBeNull();
    expect(modal).toHaveTextContent('connection-timeout');
    expect(modal).toHaveTextContent('connection deadline');
    expect(screen.getByRole('button', { name: tavernText('Reload') })).toBeEnabled();
  });

  it.each([
    'close', 'requested navigation', 'handshake navigation',
  ] as const)('keeps the old connection inactive after %s and reopening', async (transition) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Every frame message a controller handles, so the test can wait until the
    // old controller has finished its handshake instead of guessing a delay.
    const Controller = workshopController.WorkshopTavernController;
    const handle = Controller.prototype.handle;
    const handled: Promise<void>[] = [];
    vi.spyOn(Controller.prototype, 'handle').mockImplementation(function (
      this: InstanceType<typeof Controller>,
      ...args: Parameters<typeof handle>
    ) {
      const handling = handle.apply(this, args);
      handled.push(handling);
      return handling;
    });
    let resolveCharacter!: (value: string) => void;
    const character = new Promise<string>((resolve) => { resolveCharacter = resolve; });
    installBridge({ getCurrentCharacterId: () => character });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();
    const { iframe, frameWindow } = await loadOpenModal();
    if (transition !== 'handshake navigation') requestConnection(frameWindow);
    const stale = readConnectionOffer(frameWindow);
    if (transition === 'handshake navigation') {
      const handshakeHandled = hostHandlesNext(stale.childPort);
      sendHandshake(stale.childPort, stale.offer);
      await handshakeHandled;
    }
    if (transition === 'close') {
      api.close();
      api.open();
    } else {
      iframe.dispatchEvent(new Event('load'));
      expect(screen.getByRole('dialog')).toHaveTextContent('frame-load-invalid');
      screen.getByRole('button', { name: tavernText('Reload') }).click();
    }

    const current = await loadOpenModal();
    // The stale port is closed: its handshake reaches nothing, and the
    // character read it was waiting for resolves into a disposed controller.
    sendHandshake(stale.childPort, stale.offer);
    resolveCharacter('character.png');
    await Promise.allSettled(handled);
    expect(screen.getByRole('status')).toHaveTextContent(/Connecting/u);
    await completeHandshake(current.childPort, current.offer);
    expect(current.iframe).toBeVisible();
  });

  it('refreshes builtin and Mod switches on relevant saves without reading on each selection', async () => {
    const character = runtimeCharacter('手动开关角色', 'manual-switch');
    let content = runtimeContent([character]);
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockImplementation(() => fromAsync(async () => content));
    let saved: (name: unknown) => void = () => undefined;
    installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const installedSeed = await findInstalledLegacySeed(runtime.characters, character.displayName);
    const before = await runtime.characters.randLegacy(installedSeed);
    const builtinNames = before!.filter((name) => name !== character.displayName);
    expect(reader).toHaveBeenCalledOnce();

    content = { ...runtimeContent([]), builtins: new Map() };
    saved('Unrelated');
    await expect(runtime.characters.randLegacy(installedSeed)).resolves.toEqual(before);
    expect(reader).toHaveBeenCalledOnce();

    saved('Primary');
    const after = await runtime.characters.randLegacy(installedSeed);
    expect(after).toBeNull();
    expect(builtinNames.length).toBeGreaterThan(0);

    content = runtimeContent([character]);
    saved('Managed');
    const selections = await Promise.all(Array.from({ length: 8 }, () => runtime.characters.randLegacy(installedSeed)));
    expect(selections.every((selection) => JSON.stringify(selection) === JSON.stringify(before))).toBe(true);
    expect(reader).toHaveBeenCalledTimes(3);

    runtime.uninstall();
    saved('Primary');
    await expect(runtime.characters.randLegacy(installedSeed)).resolves.toBeNull();
    expect(reader).toHaveBeenCalledTimes(3);
  });

  it('refreshes the character pool when an initially missing bound primary Worldbook is restored', async () => {
    const host = createOwnerHost();
    const card = { avatar: 'character.png', name: 'Card', data: { extensions: { world: 'Primary' } } };
    host.context.characterId = 0;
    host.context.characters = [card];
    host.page.characterName = card.name;
    host.page.listedWorldbooks = [];
    const listNames = vi.fn(() => host.page.listedWorldbooks);
    host.globals.getWorldbookNames = listNames;
    const worldbookReads = () => host.requests.filter(({ pathname }) => pathname === '/api/worldinfo/get');
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule);
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const seed = { coreVersion: '5.3.0', chatId: 'restored-primary', turn: 0 };

    await runtime.api.getEntry();
    await expect(runtime.characters.randLegacy(seed)).resolves.toBeNull();
    expect(listNames).toHaveBeenCalledOnce();
    expect(worldbookReads()).toHaveLength(0);

    const uids = [3, 11, 174, 2, 37, 38, 6, 135];
    host.server.worldbooks.set('Primary', {
      entries: Object.fromEntries(uids.map((uid) => [uid, persistedWorldbookEntry({ uid })])),
    });
    host.page.listedWorldbooks.push('Primary');
    await host.events.emit('worldinfo_updated', 'Unrelated', { entries: {} });
    await expect(runtime.characters.randLegacy(seed)).resolves.toBeNull();
    expect(listNames).toHaveBeenCalledOnce();
    expect(worldbookReads()).toHaveLength(0);

    await host.events.emit('worldinfo_updated', 'Primary', { entries: {} });
    const selection = await runtime.characters.randLegacy(seed);
    expect(new Set(selection)).toEqual(new Set(['宫银叶', '青衣', '上官玥', '林若悠', '幽悦', '凌月', '慕欣心', '玖柒']));
    expect(listNames).toHaveBeenCalledTimes(2);
    expect(worldbookReads()).toMatchObject([{ body: { name: 'Primary' } }]);
  });

  it('filters directories in chat after one more read when the first one times out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const report = vi.spyOn(sentryReporter, 'reportWorkshopTavernErrorToSentry').mockImplementation(() => undefined);
    const { host, managedName, install, worldbookReads, directories } = await injectedCard();
    host.hooks.respond = ({ signal }) => {
      host.hooks.respond = undefined;
      return new Promise((_, reject) => { signal!.addEventListener('abort', () => { reject(signal!.reason as Error); }); });
    };
    const runtime = install();
    const generation = directories(runtime);
    await vi.waitFor(() => expect(worldbookReads()).toEqual([managedName]));
    await clock.advance(HOST_READ_TIMEOUT_MS);

    const { characters } = await generation;
    expect(characters).toContain('圣女·林雪');
    expect(characters).not.toContain('桃幽');
    expect(await directories(runtime)).toEqual(await generation);
    expect(worldbookReads()).toEqual([managedName, managedName, 'Primary']);
    expect(report.mock.calls).toMatchObject([[{ reason: 'host-operation-timeout', diagnostics: { recovery: 'read-recovered' } }]]);
  });

  it('drops the second read of a timed-out attempt when the chat changes during it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let finishOld!: (content: ReturnType<typeof runtimeContent>) => void;
    const old = new Promise<ReturnType<typeof runtimeContent>>((resolve) => { finishOld = resolve; });
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValueOnce(Effect.fail(new WorkshopTavernHostError('host-operation-timeout', 'timed out')))
      .mockReturnValueOnce(fromAsync(() => old))
      .mockReturnValue(Effect.succeed(runtimeContent([runtimeCharacter('新角色', 'current')])));
    let changeChat: () => void = () => undefined;
    installBridge({ captureChatChanged: (listener) => { changeChat = listener; } });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    await vi.waitFor(() => expect(reader).toHaveBeenCalledTimes(2));

    changeChat();
    finishOld(runtimeContent([runtimeCharacter('旧角色', 'running')]));
    expect(Object.keys((await runtime.api.getImages()).data.entities)).toEqual(['新角色']);
    expect(reader).toHaveBeenCalledTimes(3);
  });

  it.each([
    { reason: 'rows-invalid', change: { damaged: [directoryUids.characters] } },
    { reason: 'controller-original', change: { originalController: true } },
    { reason: 'injection-unrecorded', change: { missingRecord: true } },
  ])(
    'restores filtering on Reread when the same books no longer have $reason',
    async ({ reason, change }) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { managedName, install, setBooks, worldbookReads, directories } = await injectedCard();
      setBooks(change);
      const runtime = install();
      await runtime.api.getEntry();
      expect(warn.mock.calls.map(([, detail]) => detail)).toMatchObject([{ reason }]);

      const reread = await openSnapshots(runtime);
      setBooks();
      await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });
      // The page must have refreshed chat before a template asks for a directory.
      await runtime.api.getEntry();
      const pair = [managedName, 'Primary'];
      expect(worldbookReads()).toEqual([...pair, ...pair, ...pair]);
      const { characters } = await directories(runtime);
      expect(characters).toContain('圣女·林雪');
      expect(characters).not.toContain('桃幽');
      expect(worldbookReads()).toHaveLength(6);
    },
  );

  it('compares only the latest Reread when two snapshots arrive during a chat read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, managedName, install, setBooks, worldbookReads } = await injectedCard();
    const damaged = { damaged: [directoryUids.characters] };
    setBooks(damaged);
    const initial = jsonResponse(host.server.worldbooks.get('Primary'));
    let finish!: (response: typeof initial) => void;
    const pending = new Promise<typeof initial>((resolve) => { finish = resolve; });
    host.hooks.respond = () => {
      if (worldbookReads().at(-1) !== 'Primary') return;
      host.hooks.respond = undefined;
      return pending;
    };
    const runtime = install();
    await vi.waitFor(() => expect(worldbookReads()).toEqual([managedName, 'Primary']));
    const reread = await openSnapshots(runtime);
    setBooks();
    await reread();
    setBooks(damaged);
    await reread();
    host.requests.length = 0;
    finish(initial);
    await runtime.api.getEntry();
    expect(worldbookReads()).toEqual([]);
  });

  it('syncs a switch change on Reread even when the directory was already filtered', async () => {
    const { install, setBooks, directories } = await injectedCard();
    const runtime = install();
    expect((await directories(runtime)).characters).not.toContain('桃幽');
    const reread = await openSnapshots(runtime);
    setBooks({ taoyouEnabled: true });
    await reread();
    expect((await directories(runtime)).characters).toContain('桃幽');
  });

  it('isolates the originals after controllers recover even when all directory rows still need repair', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, install, setBooks, worldbookReads, managedName } = await injectedCard();
    host.context.eventTypes = { WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded' };
    setBooks({ missingRecord: true });
    const runtime = install();
    const scan = async () => {
      const lore = { characterLore: [{
        world: 'Primary', uid: directoryUids.characters, comment: '玄天界关键人物', disable: false,
      }] };
      await host.events.emit('worldinfo_entries_loaded', lore);
      return lore.characterLore[0]!.disable;
    };
    expect(await scan()).toBe(false);
    const reread = await openSnapshots(runtime);
    setBooks({ damaged: Object.values(directoryUids) });
    await reread();
    expect(await scan()).toBe(true);

    // Unchanged degraded results need no extra session read on another Reread.
    host.requests.length = 0;
    await reread();
    expect(await scan()).toBe(true);
    expect(worldbookReads()).toEqual([managedName, 'Primary']);
  });

  it('rechecks only a missing directory result and returns the recovered text to the waiting template', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { managedName, install, setBooks, worldbookReads } = await injectedCard();
    setBooks({ damaged: [directoryUids.characters] });
    const runtime = install();
    await runtime.api.getEntry();
    setBooks();
    expect(await runtime.directories!.factions()).toBeTypeOf('string');
    expect(worldbookReads()).toEqual([managedName, 'Primary']);

    const characters = await runtime.directories!.characters();
    expect(characters).toContain('圣女·林雪');
    expect(characters).not.toContain('桃幽');
    expect(await runtime.directories!.characters()).toBe(characters);
    expect(worldbookReads()).toEqual([managedName, 'Primary', managedName, 'Primary']);
  });

  it('cancels a template recovery and follows the new chat when the chat changes during it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, managedName, install, setBooks, worldbookReads } = await injectedCard();
    setBooks({ damaged: [directoryUids.characters] });
    const runtime = install();
    await runtime.api.getEntry();
    host.requests.length = 0;
    host.hooks.respond = ({ signal }) => {
      host.hooks.respond = undefined;
      return new Promise((_, reject) => { signal!.addEventListener('abort', () => { reject(signal!.reason as Error); }); });
    };
    const pending = runtime.directories!.characters();
    await vi.waitFor(() => expect(worldbookReads()).toEqual([managedName]));
    setBooks();
    await host.events.emit('chat_id_changed');
    expect(await pending).toContain('圣女·林雪');
    expect(host.requests[0]!.signal!.aborted).toBe(true);
    expect(worldbookReads()).toEqual([managedName, managedName, 'Primary']);
  });

  it('shares a fallback read across consecutive template calls and tries again on the next generation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, managedName, originals, install, setBooks, worldbookReads, directories } = await injectedCard();
    setBooks({ missingRecord: true });
    const runtime = install();
    await runtime.api.getEntry();
    host.requests.length = 0;
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    expect(await directories(runtime)).toEqual(originals);
    expect(worldbookReads()).toEqual([managedName, 'Primary']);
    expect(warn).toHaveBeenCalledOnce();

    await host.events.emit('generation_ended');
    setBooks();
    await host.events.emit('GENERATION_AFTER_COMMANDS', 'normal', {}, false);
    expect(await runtime.directories!.characters()).toContain('圣女·林雪');
    expect(worldbookReads()).toEqual([managedName, 'Primary', managedName, 'Primary']);
  });

  describe('beside the signed controller a card already carries', () => {
    const title = workshopDirectoryController.names.characters;
    const signedRead = workshopDirectoryController.controllers[0].reads.find(({ key }) => key === 'characters')!.after;
    const warning = vi.fn<(message: string) => void>();
    type Card = Awaited<ReturnType<typeof injectedCard>>;

    /**
     * Evaluates the signed bytes themselves. `getwi` finds an entry by its title alone, as ST-Prompt-Template does, and
     * `evaluate` stands for its template engine.
     */
    function renderCharacters(host?: Card['host'], evaluate = (content: string) => content): Promise<string> {
      const expression = signedRead.slice('<%- '.length, -' -%>'.length);
      const read = new Function('window', 'getwi', `return (async () => ${expression})()`) as (
        page: unknown, getwi: (book: null, title: string) => Promise<string>,
      ) => Promise<string>;
      const parent = {
        __DaoyuanWorkshopRuntime__: Reflect.get(window, WORKSHOP_TAVERN_RUNTIME_KEY) as unknown,
        navigator: { language: 'en-US' },
        toastr: { warning },
      };
      const primary = host?.server.worldbooks.get('Primary') as { entries: Record<string, { comment: string; content: string }> } | undefined;
      return read({ parent }, async (_, name) => {
        const entry = Object.values(primary?.entries ?? {}).find(({ comment }) => comment.includes(name));
        return entry ? evaluate(entry.content) : '';
      });
    }

    beforeEach(() => {
      warning.mockClear();
      Reflect.set(window, 'toastr', { warning });
      // A Chinese page in an English browser: a second notice would also be in another language.
      document.documentElement.lang = 'zh-CN';
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      Reflect.deleteProperty(window, 'toastr');
      document.documentElement.lang = '';
    });

    it.each([
      ['missing rows', { characterDirectory: { content: '- 桃幽（女）' } }, { reason: 'rows-invalid', recovery: null }],
      ['no record', { missingRecord: true }, { reason: 'injection-unrecorded', recovery: 'record' }],
    ] as const)('explains a directory with %s once, in the page’s language, until it is filtered', async (_, change, status) => {
      const { host, originals, install, setBooks } = await injectedCard();
      setBooks(change);
      install();
      const unfiltered = 'characterDirectory' in change ? change.characterDirectory.content : originals.characters;
      expect(await renderCharacters(host)).toBe(unfiltered);
      expect(await renderCharacters(host)).toBe(unfiltered);
      const notices = [describeDirectoryInjection({ ...status, affected: [{ uid: directoryUids.characters, title }] }, 'zh')];
      expect(warning.mock.calls.map(([message]) => message)).toEqual(notices);

      setBooks();
      await host.events.emit('chat_id_changed');
      expect(await renderCharacters(host)).not.toContain('桃幽');
      expect(warning.mock.calls.map(([message]) => message)).toEqual(notices);
    });

    it('leaves a directory that needs the template engine to the card’s own read', async () => {
      const { host, install, setBooks } = await injectedCard();
      setBooks({ characterDirectory: { content: '<%- await getwi(null, "note") -%>' } });
      install();
      expect(await renderCharacters(host, () => 'evaluated')).toBe('evaluated');
    });

    it('keeps an entry reused under the directory’s UID out of the prompt', async () => {
      const { host, install, setBooks } = await injectedCard();
      setBooks({ characterDirectory: { title: 'My characters', content: 'private notes' } });
      install();
      expect(await renderCharacters(host)).toBe('');
      expect(warning.mock.calls.map(([message]) => message)).toContain(describeDirectoryInjection({
        reason: 'entry-retitled', recovery: null, affected: [{ uid: directoryUids.characters, title }],
      }, 'zh'));
    });

    it('keeps the card’s own notice without Scripts', async () => {
      const { host, originals } = await injectedCard();
      expect(await renderCharacters(host)).toBe(originals.characters);
      expect(warning).toHaveBeenCalledOnce();
    });

    it('warns again when another character has the same problem', async () => {
      const { host, install } = await injectedCard();
      host.page.bindings = { primary: 'Primary', additional: [] };
      const runtime = install();
      await runtime.directories!.characters();
      await host.events.emit('chat_id_changed');
      await runtime.directories!.characters();
      expect(warning).toHaveBeenCalledOnce();

      host.page.characterId = 'another.png';
      await host.events.emit('chat_id_changed');
      await runtime.directories!.characters();
      expect(warning).toHaveBeenCalledTimes(2);
    });
  });

  it('filters directories in chat after a Reread once the host recovers from a lasting failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { host, managedName, install, worldbookReads, directories } = await injectedCard();
    host.hooks.respond = () => Promise.reject(new TypeError('Failed to fetch'));
    const runtime = install();
    const original = { factions: null, characters: null, immortalCharacters: null };
    expect(await directories(runtime)).toEqual(original);
    expect(worldbookReads()).toEqual([managedName, managedName]);
    expect(consoleError).toHaveBeenCalledOnce();

    // All three calls share one new attempt, with no further retry on a failed transfer.
    expect(await directories(runtime)).toEqual(original);
    expect(worldbookReads()).toEqual([managedName, managedName, managedName]);
    expect(consoleError).toHaveBeenCalledTimes(2);

    host.hooks.respond = undefined;
    host.requests.length = 0;
    const reread = await openSnapshots(runtime);
    await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });
    await runtime.api.getEntry();
    const { characters } = await directories(runtime);
    expect(characters).toContain('圣女·林雪');
    expect(characters).not.toContain('桃幽');
    const captured = [managedName, 'Primary'];
    expect(worldbookReads()).toEqual([...captured, managedName, 'Primary']);

    // Chat has its content, so the next Reread reads for the page alone.
    host.requests.length = 0;
    await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });
    expect((await directories(runtime)).characters).toBe(characters);
    expect(worldbookReads()).toEqual(captured);
  });

  it('filters directories in chat after a Reread during a second read that also times out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const report = vi.spyOn(sentryReporter, 'reportWorkshopTavernErrorToSentry').mockImplementation(() => undefined);
    const { host, managedName, install, worldbookReads, directories } = await injectedCard();
    host.hooks.respond = () => {
      host.hooks.respond = ({ signal }) => {
        host.hooks.respond = undefined;
        return new Promise((_, reject) => { signal!.addEventListener('abort', () => { reject(signal!.reason as Error); }); });
      };
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    const runtime = install();
    await vi.waitFor(() => expect(worldbookReads()).toEqual([managedName, managedName]));
    const reread = await openSnapshots(runtime);
    await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });
    await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });

    const generation = directories(runtime);
    host.requests.length = 0;
    await clock.advance(HOST_READ_TIMEOUT_MS);
    const { characters } = await generation;
    expect(characters).toContain('圣女·林雪');
    expect(characters).not.toContain('桃幽');
    // Both Rereads share the one read that restores chat.
    expect(worldbookReads()).toEqual([managedName, 'Primary']);
    expect(report.mock.calls.map(([{ reason }]) => reason)).toEqual(['host-request-failed', 'host-operation-timeout']);
  });

  it('filters directories in chat after a Reread lists the primary Worldbook missing at first', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, managedName, install, directories } = await injectedCard();
    host.page.listedWorldbooks = [managedName];
    const runtime = install();
    expect((await directories(runtime)).characters).toBeNull();
    expect(consoleWarn.mock.calls.map(([, detail]) => detail)).toMatchObject([{ reason: 'primary-worldbook-missing' }]);

    host.page.listedWorldbooks = [managedName, 'Primary'];
    const reread = await openSnapshots(runtime);
    await reread();
    expect((await directories(runtime)).characters).toContain('圣女·林雪');
  });

  it('waits for the next template to recheck a Workshop Worldbook that Reread still finds unlinked', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, originals, install, worldbookReads, directories } = await injectedCard();
    host.page.bindings = { primary: 'Primary', additional: [] };
    const runtime = install();
    expect(await directories(runtime)).toEqual(originals);

    const reread = await openSnapshots(runtime);
    host.requests.length = 0;
    await expect(reread()).resolves.toMatchObject({ type: 'snapshot' });
    await expect(runtime.api.getEntry()).rejects.toMatchObject({ code: 'WORKSHOP_ENTRIES_INVALID' });
    expect(worldbookReads().filter((name) => name === 'Primary')).toHaveLength(1);
    expect(await directories(runtime)).toEqual(originals);
    expect(worldbookReads().filter((name) => name === 'Primary')).toHaveLength(2);
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('shares a running read with saves during it and reads afresh after it settles', async () => {
    let finishRunning!: (content: ReturnType<typeof runtimeContent>) => void;
    const running = new Promise<ReturnType<typeof runtimeContent>>((resolve) => { finishRunning = resolve; });
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValueOnce(fromAsync(() => running))
      .mockReturnValue(Effect.succeed(runtimeContent([runtimeCharacter('新角色', 'current')])));
    let saved: (name: unknown) => void = () => undefined;
    installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const waiter = runtime.api.getImages();
    saved('Primary');
    saved('Primary');
    expect(reader).toHaveBeenCalledOnce();

    finishRunning(runtimeContent([runtimeCharacter('旧角色', 'running')]));
    expect(Object.keys((await waiter).data.entities)).toEqual(['旧角色']);
    expect(reader).toHaveBeenCalledOnce();

    saved('Primary');
    expect(Object.keys((await runtime.api.getImages()).data.entities)).toEqual(['新角色']);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it('isolates only injected primary-book directory rows during the scan and keeps the originals readable', async () => {
    const content = runtimeContent([]);
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValue(Effect.succeed({ ...content, directories: { ...filtering, resolutions: {
        factions: { status: 'filtered', text: 'one faction' },
        characters: { status: 'filtered', text: '' },
        immortalCharacters: { status: 'filtered', text: '玖柒' },
      } } }));
    const host = createOwnerHost();
    host.context.eventTypes = { WORLDINFO_ENTRIES_LOADED: 'worldinfo_entries_loaded' };
    const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule);
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const faction = Object.freeze({ world: 'Primary', uid: 24, comment: '玄天界主要势力与组织', disable: false });
    const characters = Object.freeze({ world: 'Primary', uid: 36, comment: '\t玄天界关键人物　\r\nLocal note', disable: false });
    const immortal = Object.freeze({ world: 'Primary', uid: 5, comment: '仙界关键人物', disable: false });
    const foreign = { ...faction, world: 'Other' };
    const controller = { ...faction, uid: 93 };
    const lore = { characterLore: [characters, foreign, controller], globalLore: [faction, immortal] };
    await host.events.emit('worldinfo_entries_loaded', lore);
    expect(lore.characterLore).toEqual([{ ...characters, disable: true }, foreign, controller]);
    expect(lore.globalLore).toEqual([{ ...faction, disable: true }, { ...immortal, disable: true }]);
    expect(await runtime.directories?.immortalCharacters()).toBe('玖柒');
    expect(await runtime.directories?.characters()).toBe('');
    expect(reader).toHaveBeenCalledOnce();
    reader.mockReturnValue(Effect.succeed(content));
    await host.events.emit('worldinfo_updated', 'Managed');
    const standalone = { characterLore: [characters, faction] };
    await host.events.emit('worldinfo_entries_loaded', standalone);
    expect(standalone.characterLore).toEqual([characters, faction]);
    expect(await runtime.directories?.characters()).toBeNull();
  });

  it('says once why directories are not isolated or filtered', async () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const toast = vi.fn();
    Reflect.set(window, 'toastr', { warning: toast });
    try {
      const filtered = { status: 'filtered', text: '' } as const;
      const resolutions = { factions: filtered, characters: filtered, immortalCharacters: filtered };
      const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
        .mockReturnValue(Effect.succeed({ ...runtimeContent([]), directories: { ...filtering, resolutions } }));
      let saved: (name: unknown) => void = () => undefined;
      // This bridge has no World Info hook.
      installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      expect(await runtime.directories?.characters()).toBe('');
      const affected = [{ uid: directoryUids.characters, title: workshopDirectoryController.names.characters }];
      const broken = { status: 'unfiltered', reason: 'rows-invalid', missingRows: 1, repeatedRows: 0 } as const;
      reader.mockReturnValue(Effect.succeed({
        ...runtimeContent([]),
        directories: { ...filtering, reason: broken.reason, affected, resolutions: { ...resolutions, characters: broken } },
      }));
      for (let read = 0; read < 2; read += 1) {
        saved('Primary');
        expect(await runtime.directories?.characters()).toBeNull();
        expect(await runtime.directories?.factions()).toBe('');
      }
      const partial = { status: 'partial', reason: 'controller-incomplete', text: 'Filtered local content' } as const;
      reader.mockReturnValue(Effect.succeed({
        ...runtimeContent([]),
        directories: { ...filtering, reason: partial.reason, affected, resolutions: { ...resolutions, characters: partial } },
      }));
      saved('Primary');
      expect(await runtime.directories?.characters()).toBe(partial.text);
      const { status: _status, ...facts } = broken;
      expect(consoleWarn.mock.calls.map(([, detail]) => detail)).toEqual([
        { reason: 'isolation-hook-missing' },
        { reason: broken.reason, directories: [{ directory: 'characters', ...facts }] },
        { reason: partial.reason, directories: [{ directory: 'characters', reason: partial.reason }] },
      ]);
      expect(new Set(toast.mock.calls.map(([message]) => message)).size).toBe(3);
      expect(toast).toHaveBeenCalledTimes(3);
    } finally {
      Reflect.deleteProperty(window, 'toastr');
    }
  });

  it('names an unlinked Workshop book once per outage in chat and stops once it is linked', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const toast = vi.fn();
    Reflect.set(window, 'toastr', { warning: toast });
    try {
      const unread = { status: 'not-injected', reason: 'managed-worldbook-unbound' } as const;
      const status = { ...filtering, reason: unread.reason, recovery: 'relink' } as const;
      const unlinked = Effect.fail(new workshopController.WorkshopTavernRuntimeEntitiesInvalidError(unread.reason, undefined, {
        ...status, resolutions: { factions: unread, characters: unread, immortalCharacters: unread },
      }));
      const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent').mockReturnValue(unlinked);
      let saved: (name: unknown) => void = () => undefined;
      installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      expect(await runtime.directories?.characters()).toBeNull();
      saved('Primary');
      expect(await runtime.directories?.characters()).toBeNull();
      const guidance = [describeDirectoryInjection(status, 'en')];
      expect(toast.mock.calls.map(([message]) => message)).toEqual(guidance);

      const linked = { status: 'filtered', text: 'one faction' } as const;
      reader.mockReturnValue(Effect.succeed({ ...runtimeContent([]), builtins: new Map(), directories: {
        ...filtering, resolutions: { factions: linked, characters: linked, immortalCharacters: linked },
      } }));
      saved('Primary');
      expect(await runtime.directories?.factions()).toBe('one faction');
      reader.mockReturnValue(unlinked);
      saved('Primary');
      expect(await runtime.directories?.factions()).toBeNull();
      expect(toast.mock.calls.map(([message]) => message)).toEqual([...guidance, ...guidance]);
    } finally {
      Reflect.deleteProperty(window, 'toastr');
    }
  });

  it('scans authored keys and retains confirmed names across content refresh', async () => {
    const keyOf = (name: string) => `${name}之键`;
    const character = {
      ...runtimeCharacter('预备角色', 'prepared'),
      primaryKeys: ['另一个称呼'],
    };
    let content = {
      ...runtimeContent([character]),
      builtins: new Map<number, BuiltinCharacter>(enabledBuiltinEntryUids.flatMap((uid) => {
        const builtin = getApplauseCharacterById(uid);
        return builtin ? [[uid, { primaryKeys: [keyOf(builtin.name)] }] as const] : [];
      })),
    };
    vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockImplementation(() => fromAsync(async () => content));
    let saved: (name: unknown) => void = () => undefined;
    let startGeneration: (type: string, dryRun: boolean) => Promise<void> = async () => undefined;
    let endGeneration: () => void = () => undefined;
    let activated: (entries: unknown) => void = () => undefined;
    let lastMessageId = 0;
    let scanInput: string | null = null;
    installBridge({
      captureWorldbookChanged: (listener) => { saved = listener; },
      onGenerationStart: (listener: (type: string, dryRun: boolean) => Promise<void>) => {
        startGeneration = listener;
        return { stop: () => undefined };
      },
      onGenerationEnd: (listener: () => void) => {
        endGeneration = listener;
        return { stop: () => undefined };
      },
      onWorldInfoActivated: (listener: (entries: unknown) => void) => {
        activated = listener;
        return { stop: () => undefined };
      },
      readCharacterPoolGeneration: () => ({
        chatId: 'host-refresh',
        lastMessageId,
        regexExecutionAllowed: true,
        regexes: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map((_, slotIndex) => ({
          replaceString: workshopCharacterPoolReplaceString('5.3.0', slotIndex),
          placement: [5],
          promptOnly: true,
          disabled: false,
        })),
      }),
      setCharacterPoolScanInput: (text: string | null) => {
        scanInput = text;
      },
    });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    // A normal generation seeds with twice the last message index.
    const generationSeed = await findInstalledLegacySeed(
      runtime.characters,
      character.displayName,
      (turn) => turn % 2 === 0,
    );
    lastMessageId = generationSeed.turn / 2;
    const scanned = await runtime.characters.randLegacy(generationSeed);

    await startGeneration('normal', false);
    expect(scanInput).toBe(scanned!.flatMap((name) => (
      name === character.displayName ? [name, '另一个称呼'] : [name, keyOf(name)]
    )).join('\n'));
    expect(await runtime.characters.randLegacy(generationSeed)).not.toContain(character.displayName);
    // The Regex reads a later lastMessageId after a refresh removed the character.
    const replacementSeed = { ...generationSeed, turn: generationSeed.turn + 1 };
    content = runtimeContent([]);
    saved('Managed');
    activated([{ world: character.worldbookName, uid: character.uid, content: 'Character lore' }]);
    await expect(runtime.characters.randLegacy(replacementSeed)).resolves.toEqual(scanned);

    endGeneration();
    expect(scanInput).toBeNull();
    expect(await runtime.characters.randLegacy(replacementSeed))
      .not.toContain(character.displayName);

    await startGeneration('normal', false);
    expect(scanInput).not.toBeNull();
    runtime.uninstall();
    expect(scanInput).toBeNull();
  });

  it('publishes newly applied characters without waiting for a chat change or modal close', async () => {
    const controller = deferControllerMutation();
    const readback = captureApplyReadbackHooks();
    const character = runtimeCharacter('应用后角色', 'applied');
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValueOnce(Effect.succeed(runtimeContent([])))
      .mockReturnValue(Effect.succeed(runtimeContent([character])));
    let saved: (name: unknown) => void = () => undefined;
    installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    await runtime.api.getEntry();
    try {
      runtime.open();
      const { childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect((screen.getByRole('button', { name: tavernText('Close'), hidden: true }) as HTMLButtonElement).disabled).toBe(true));
      const characters = runtime.characters.randLegacy({ coreVersion: '5.3.0', chatId: 'apply', turn: 0 });
      await expectPromisePending(characters);
      saved('Primary');
      saved('Managed');
      expect(reader).toHaveBeenCalledOnce();
      readback.start();
      await runPromise(readback.succeed(capturedRuntimeState(character)));
      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      expect(await characters).toHaveLength(8);
      const selectedSeed = await findInstalledLegacySeed(runtime.characters, character.displayName);
      expect(await runtime.characters.randLegacy(selectedSeed)).toContain(character.displayName);
      expect(reader).toHaveBeenCalledOnce();
      acknowledgeMutationTerminal(childPort, offer);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('atomically refreshes installed entries, character candidates, and images', async () => {
    const firstName = '宿主角色甲';
    const secondName = '宿主角色乙';
    const firstCharacter = runtimeCharacter(firstName, 'first');
    const secondCharacter = runtimeCharacter(secondName, 'second');
    type RuntimeEntities = Effect.Success<ReturnType<
      typeof workshopController.readWorkshopTavernRuntimeContent
    >>;
    let finishInitial!: (entities: RuntimeEntities) => void;
    const initialScan = new Promise<RuntimeEntities>((resolve) => {
      finishInitial = resolve;
    });
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    ).mockReturnValueOnce(fromAsync(() => initialScan));
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let notifyChatChanged: () => void = () => {
      throw new TypeError('Character listener is unavailable');
    };
    installBridge({ captureChatChanged: (listener) => { notifyChatChanged = listener; } });
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const publicApi = runtime.api;
    const firstEntryWaiter = publicApi.getEntry();
    const firstWaiter = publicApi.getImages();
    const concurrentWaiter = publicApi.getImages();

    await expectPromisePending(firstWaiter);
    expect(reader).toHaveBeenCalledTimes(1);
    finishInitial(runtimeContent([firstCharacter]));
    const [firstEntries, firstIndex, concurrentIndex] = await Promise.all([
      firstEntryWaiter,
      firstWaiter,
      concurrentWaiter,
    ]);
    expect(concurrentIndex).toBe(firstIndex);
    expect(Object.keys(firstIndex.data.entities)).toEqual([firstName]);
    expect(firstEntries.data.entries).toHaveLength(1);
    expect(firstEntries.data.entries[0]).toMatchObject({
      displayName: firstName,
      kind: 'character',
      packageId: firstCharacter.packageId,
      version: firstCharacter.version,
      entryId: firstCharacter.entryId,
    });
    await expect(publicApi.getEntry()).resolves.toBe(firstEntries);
    await expect(publicApi.getImages()).resolves.toBe(firstIndex);
    const firstSeed = await findInstalledLegacySeed(
      runtime.characters,
      firstName,
    );

    let finishSuperseded!: (entities: RuntimeEntities) => void;
    const supersededScan = new Promise<RuntimeEntities>((resolve) => {
      finishSuperseded = resolve;
    });
    reader.mockReturnValueOnce(fromAsync(() => supersededScan));
    notifyChatChanged();
    const switchingEntryWaiter = publicApi.getEntry();
    const switchingWaiter = publicApi.getImages();
    await expectPromisePending(switchingEntryWaiter);
    await expectPromisePending(switchingWaiter);

    const switchingCharacters = runtime.characters.randLegacy(firstSeed);
    await expectPromisePending(switchingCharacters);

    let finishCurrent!: (entities: RuntimeEntities) => void;
    const currentScan = new Promise<RuntimeEntities>((resolve) => {
      finishCurrent = resolve;
    });
    reader.mockReturnValueOnce(fromAsync(() => currentScan));
    notifyChatChanged();
    await vi.waitFor(() => expect(reader).toHaveBeenCalledTimes(3));
    finishSuperseded(runtimeContent([firstCharacter]));
    await expectPromisePending(switchingEntryWaiter);
    await expectPromisePending(switchingWaiter);
    finishCurrent(runtimeContent([secondCharacter]));
    const [secondEntries, secondIndex] = await Promise.all([
      switchingEntryWaiter,
      switchingWaiter,
    ]);
    expect(secondEntries.data.entries[0]?.displayName).toBe(secondName);
    expect(await switchingCharacters).not.toContain(firstName);
    expect(Object.keys(secondIndex.data.entities)).toEqual([secondName]);
    const secondSeed = await findInstalledLegacySeed(
      runtime.characters,
      secondName,
    );

    reader.mockReturnValueOnce(Effect.succeed(runtimeContent([])));
    notifyChatChanged();
    await expect(publicApi.getEntry()).resolves.toMatchObject({
      data: { entries: [] },
    });
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_EMPTY',
    });
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_EMPTY',
    });
    expect(await runtime.characters.randLegacy(secondSeed)).not.toContain(secondName);

    reader.mockReturnValueOnce(Effect.succeed(runtimeContent([secondCharacter])));
    notifyChatChanged();
    await expect(publicApi.getImages()).resolves.toMatchObject({
      data: { entities: { [secondName]: expect.any(Object) } },
    });

    reader.mockReturnValueOnce(Effect.succeed(runtimeContent([
      secondCharacter,
      {
        ...secondCharacter,
        entryId: entryIdFor('conflicting-worldbook'),
        kind: 'worldbook',
      },
    ])));
    notifyChatChanged();
    await expect(publicApi.getEntry()).resolves.toMatchObject({
      data: { entries: [{}, {}] },
    });
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_INVALID', cause: { reason: 'entity-type-ambiguous' },
    });

    reader.mockReturnValue(Effect.fail(
      new workshopController.WorkshopTavernRuntimeEntitiesInvalidError('worldbook-inventory-mismatch'),
    ));
    notifyChatChanged();
    await expect(publicApi.getEntry()).rejects.toMatchObject({
      code: 'WORKSHOP_ENTRIES_INVALID', cause: { reason: 'worldbook-inventory-mismatch' },
    });
    const reported = consoleError.mock.calls.length;
    expect(reported).toBeGreaterThan(0);
    // The same broken installation is reported once, not on every chat change.
    notifyChatChanged();
    await expect(publicApi.getEntry()).rejects.toMatchObject({ code: 'WORKSHOP_ENTRIES_INVALID' });
    expect(consoleError).toHaveBeenCalledTimes(reported);
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_INVALID',
    });

    const refreshError = new TypeError('host read failure');
    reader.mockReturnValueOnce(Effect.fail(refreshError));
    notifyChatChanged();
    await expect(publicApi.getEntry()).rejects.toMatchObject({
      code: 'WORKSHOP_ENTRIES_READ_FAILED',
    });
    // An unclassified failure stays visible without a retry from a template.
    expect(await runtime.directories!.characters()).toBeNull();
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_READ_FAILED', cause: refreshError,
    });
    await expect(publicApi.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_READ_FAILED',
    });
    await expect(runtime.characters.randLegacy(secondSeed)).resolves.toBeNull();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('content runtime refresh'),
      refreshError,
    );
    expect(consoleWarn.mock.calls.map(([, facts]) => facts)).toEqual([
      expect.objectContaining({ reason: 'entity-type-ambiguous' }),
      { reason: 'content-unavailable', content: 'read-failed' },
    ]);
  });

  it('reuses entry state when only images change', async () => {
    const character = runtimeCharacter('图片更新角色', 'image-only');
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    )
      .mockReturnValueOnce(Effect.succeed(runtimeContent([{ ...character, images: [] }])))
      .mockReturnValueOnce(Effect.succeed(runtimeContent([character])));
    const entryStates: Event[] = [];
    const onEntryState = (event: Event) => { entryStates.push(event); };
    let notifyChatChanged: () => void = () => {
      throw new TypeError('Character listener is unavailable');
    };
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    try {
      installBridge({
        captureChatChanged(listener) {
          notifyChatChanged = listener;
        },
      });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const initialEntries = await runtime.api.getEntry();
      await expect(runtime.api.getImages()).rejects.toMatchObject({
        code: 'WORKSHOP_IMAGES_EMPTY',
      });
      expect(entryStates).toHaveLength(1);

      notifyChatChanged();
      const [refreshedEntries, images] = await Promise.all([
        runtime.api.getEntry(),
        runtime.api.getImages(),
      ]);

      expect(refreshedEntries).toBe(initialEntries);
      expect(refreshedEntries.data.revision).toBe(
        initialEntries.data.revision,
      );
      expect(Object.keys(images.data.entities)).toEqual(['图片更新角色']);
      expect(reader).toHaveBeenCalledTimes(2);
      expect(entryStates).toHaveLength(1);
    } finally {
      window.removeEventListener(
        WORKSHOP_ENTRY_INDEX_STATE_EVENT,
        onEntryState,
      );
    }
  });

  it('classifies a lifecycle subscription failure for both public projections', async () => {
    const subscriptionError = new TypeError('fixture subscription failure');
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);
    installBridge({
      captureChatChanged() {
        throw subscriptionError;
      },
    });

    const runtime = installWorkshopTavernHost(registration('release-1'));

    await expect(runtime.api.getEntry()).rejects.toMatchObject({
      code: 'WORKSHOP_ENTRIES_READ_FAILED',
    });
    await expect(runtime.api.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_IMAGES_READ_FAILED',
    });
    // A template cannot restore missing lifecycle listeners by reading the books.
    expect(await runtime.directories!.characters()).toBeNull();
    await expect(runtime.api.getEntry()).rejects.toMatchObject({ cause: subscriptionError });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('content runtime lifecycle subscription'),
      subscriptionError,
    );
  });

  it('seeds verified content without another read, including terminal replay', async () => {
    const controller = deferControllerMutation();
    const readback = captureApplyReadbackHooks();
    const character = runtimeCharacter('Verified character', 'verified');
    const captured = capturedRuntimeState(character);
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValue(Effect.succeed(runtimeContent([])));
    let saved: (name: unknown) => void = () => undefined;
    try {
      installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      await runtime.api.getEntry();
      runtime.open();
      const { modal, frameWindow, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const entries = runtime.api.getEntry();
      const images = runtime.api.getImages();
      await expectPromisePending(entries);

      // Self-save events before readback are covered by the durable scope.
      saved('Primary');
      readback.start();
      await runPromise(readback.succeed(captured));
      expect((await entries).data.entries[0]?.displayName).toBe(character.displayName);
      expect(Object.keys((await images).data.entities)).toEqual([character.displayName]);
      // A missing directory must leave the verified result in place until ACK.
      expect(await runtime.directories!.characters()).toBeNull();
      await findInstalledLegacySeed(runtime.characters, character.displayName);
      expect(reader).toHaveBeenCalledOnce();

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      const firstTerminal = await terminal;
      await clock.advance(750);
      const replay = await connectTerminalReplay(frameWindow);
      expect(await waitForMutationTerminal(replay.childPort)).toEqual(firstTerminal);
      acknowledgeMutationTerminal(replay.childPort, replay.offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(false));
      expect(reader).toHaveBeenCalledOnce();
      expect((await runtime.api.getEntry()).data.entries[0]?.displayName).toBe(character.displayName);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('does not retain a seed invalidated synchronously by an entry-index listener', async () => {
    const controller = deferControllerMutation();
    const readback = captureApplyReadbackHooks();
    const captured = capturedRuntimeState(runtimeCharacter('Verified character', 'verified-listener'));
    const current = runtimeCharacter('Newer character', 'newer-listener');
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValueOnce(Effect.succeed(runtimeContent([])))
      .mockReturnValueOnce(Effect.succeed(runtimeContent([current])));
    let saved: (name: unknown) => void = () => undefined;
    const invalidate = () => { saved(captured.worldbooks[0]!.name); };
    try {
      installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      await runtime.api.getEntry();
      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      readback.start();
      window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, invalidate, { once: true });
      await runPromise(readback.succeed(captured));
      const entries = runtime.api.getEntry();
      await expectPromisePending(entries);
      expect(reader).toHaveBeenCalledOnce();

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      acknowledgeMutationTerminal(childPort, offer);
      expect((await entries).data.entries[0]?.displayName).toBe(current.displayName);
      expect(reader).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, invalidate);
      controller.finishMutationIfPending();
    }
  });

  it.each(['during-readback', 'after-readback', 'after-terminal'] as const)(
    'defers a %s Worldbook invalidation until ACK and writer idle', async (timing) => {
      const controller = deferControllerMutation();
      const readback = captureApplyReadbackHooks();
      const captured = capturedRuntimeState(runtimeCharacter('Readback character', 'readback'));
      const current = runtimeCharacter('External edit character', 'external');
      const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
        .mockReturnValueOnce(Effect.succeed(runtimeContent([])))
        .mockReturnValueOnce(Effect.succeed(runtimeContent([current])));
      let saved: (name: unknown) => void = () => undefined;
      let idle!: () => void;
      vi.spyOn(workshopController.WorkshopTavernController.prototype, 'whenIdle')
        .mockReturnValue(new Promise<void>((resolve) => { idle = resolve; }));
      try {
        installBridge({ captureWorldbookChanged: (listener) => { saved = listener; } });
        const runtime = installWorkshopTavernHost(registration('release-1'));
        await runtime.api.getEntry();
        runtime.open();
        const { modal, childPort, offer } = await connectOpenModal();
        beginDeferredMutation(childPort, offer);
        await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
        readback.start();
        if (timing === 'during-readback') saved(captured.worldbooks[0]!.name);
        await runPromise(readback.succeed(captured));
        if (timing === 'after-readback') saved(captured.worldbooks[0]!.name);
        const terminal = waitForMutationTerminal(childPort);
        controller.finishMutation();
        await terminal;
        if (timing === 'after-terminal') saved(captured.worldbooks[0]!.name);
        const entries = runtime.api.getEntry();
        await expectPromisePending(entries);
        expect(reader).toHaveBeenCalledOnce();
        const acknowledged = hostHandlesNext(childPort);
        acknowledgeMutationTerminal(childPort, offer);
        await acknowledged;
        await expectPromisePending(entries);
        expect(reader).toHaveBeenCalledOnce();
        idle();
        expect((await entries).data.entries[0]?.displayName).toBe(current.displayName);
        expect(reader).toHaveBeenCalledTimes(2);
      } finally {
        idle();
        controller.finishMutationIfPending();
      }
    },
  );

  it('clears the character snapshot while reload waits for mutation', async () => {
    const controller = deferControllerMutation();
    const readback = captureApplyReadbackHooks();
    const displayName = '宿主角色甲';
    const character = runtimeCharacter(displayName, 'mutation');
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    ).mockReturnValue(Effect.succeed(runtimeContent([character])));
    try {
      installBridge();
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const publicApi = runtime.api;
      const initialIndex = await publicApi.getImages();
      expect(Object.keys(initialIndex.data.entities)).toEqual([displayName]);
      const installedSeed = await findInstalledLegacySeed(
        runtime.characters,
        displayName,
      );

      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      const closeButton = getCloseButton(modal);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));

      expect(() => runtime.registerBridge(registration('release-2')))
        .toThrow(expect.objectContaining({ reason: 'different-release' }));
      installBridge();
      runtime.registerBridge(registration('release-1'));
      const deferredImages = publicApi.getImages();

      await expectPromisePending(deferredImages);
      const pendingCharacters = runtime.characters.randLegacy(installedSeed);
      await expectPromisePending(pendingCharacters);

      const terminal = waitForMutationTerminal(childPort);
      readback.start();
      await runPromise(readback.succeed(capturedRuntimeState(runtimeCharacter('Old bridge character', 'old-bridge'))));
      controller.finishMutation();
      await terminal;
      await expectPromisePending(deferredImages);
      expect(reader).toHaveBeenCalledOnce();
      acknowledgeMutationTerminal(childPort, offer);
      const refreshedIndex = await deferredImages;
      expect(await pendingCharacters).toContain(displayName);
      expect(reader).toHaveBeenCalledTimes(2);
      expect(Object.keys(refreshedIndex.data.entities)).toEqual([displayName]);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it.each([false, true])('retires a departed writer immediately and respects its latch (replacement %s)', async (replace) => {
    const controller = deferControllerMutation();
    const readback = captureApplyReadbackHooks();
    const reader = vi.spyOn(workshopController, 'readWorkshopTavernRuntimeContent')
      .mockReturnValue(Effect.succeed(runtimeContent([])));
    try {
      installBridge();
      const owner: unknown = Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY);
      const runtime = installWorkshopTavernHost(registration('release-1'));
      await runtime.api.getEntry();
      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      const lifecycle = getHostLifecycle(window, runtime)!;
      lifecycle.retireBridge(owner);
      await expect(runtime.api.getImages()).rejects.toMatchObject({ code: 'WORKSHOP_API_STALE' });
      const terminal = waitForMutationTerminal(childPort);
      if (replace) {
        installBridge();
        runtime.registerBridge(registration('release-1'));
        lifecycle.retireBridge(owner); // Delayed departure cannot retire the queued replacement.
      }
      readback.start();
      await runPromise(readback.succeed(capturedRuntimeState(runtimeCharacter('Departed card', 'departed'))));
      controller.finishMutation();
      await terminal;
      expect(reader).toHaveBeenCalledOnce();
      acknowledgeMutationTerminal(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(false));
      if (replace) {
        expect((await runtime.api.getEntry()).data.entries).toEqual([]);
      } else {
        await expect(runtime.api.getEntry()).rejects.toMatchObject({ code: 'WORKSHOP_API_STALE' });
        expect(reader).toHaveBeenCalledOnce();
      }
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('drains a managed HTTP edit from a departed runner before admitting a replacement write', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = createOwnerHost();
    const card = { avatar: 'character.png', name: 'Card', data: { extensions: {} } };
    host.context.characterId = 0;
    host.context.characters = [card];
    host.page.bindings = { primary: null, additional: [] };
    host.page.characterName = card.name;
    for (const installationId of ['123e4567-e89b-42d3-a456-426614174001', '123e4567-e89b-42d3-a456-426614174002']) {
      const binding = createWorkshopTavernControlEntry('binding', 1, {
        kind: 'character-binding', installationId, characterId: card.avatar,
      });
      host.server.worldbooks.set(workshopTavernWorldbookName(installationId), {
        entries: { 1: persistedWorldbookEntry({ comment: binding.name, disable: true, content: '', extra: binding.extra }) },
      });
    }
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    host.hooks.respond = async (request) => {
      if (request.pathname === '/api/characters/get') return jsonResponse(card);
      if (request.pathname === '/api/worldinfo/edit') await held;
      return jsonResponse(host.persisted(request));
    };
    const publish = () => {
      const bridge = createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule);
      Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
      return bridge;
    };
    const owner = publish();
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const first = await openMaintenance(runtime);
    try {
      const terminal = applyOfferedRepairs(first, 'detach');
      await vi.waitFor(() => expect(host.writesOf('editWorldbook')).toHaveLength(1));
      getHostLifecycle(window, runtime)!.retireBridge(owner);
      publish();
      runtime.registerBridge(registration('release-1'));
      await clock.advance(HOST_WRITE_TIMEOUT_MS);
      await expect(terminal).resolves.toMatchObject({ type: 'failure', partial: true });
      const acknowledged = hostHandlesNext(first.childPort);
      acknowledgeMutationTerminal(first.childPort, first.offer);
      await acknowledged;
      runtime.close();
      runtime.open();
      expect(screen.getByRole('button', { name: tavernText('Reload') })).toBeDisabled();
      expect(host.writesOf('editWorldbook')).toHaveLength(1);

      release();
      await vi.waitFor(() => expect(screen.getByRole('button', { name: tavernText('Reload') })).toBeEnabled());
      const next = await openMaintenance(runtime);
      expect(next.inspection.records.filter(({ actions }) => actions.includes('detach'))).toHaveLength(1);
      await expect(applyOfferedRepairs(next, 'detach')).resolves.toMatchObject({ type: 'maintenance-result' });
      acknowledgeMutationTerminal(next.childPort, next.offer);
      expect([...host.server.worldbooks.values()]).toEqual([{ entries: {} }, { entries: {} }]);
      expect(host.worldInfoCache).toEqual(host.server.worldbooks);
    } finally {
      release();
    }
  });

  it.each(['owner stays', 'owner leaves', 'owner leaves after replacement queued'] as const)(
    'finishes the admitted deletion and fences the next by runner lifetime (%s)',
    async (scenario) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const first = 'DaoYuan Workshop · First';
      const second = 'DaoYuan Workshop · Second';
      const books = new Set([first, second]);
      const submitted: string[] = [];
      let finishDelete!: () => void;
      const pendingDelete = new Promise<void>((resolve) => { finishDelete = resolve; });
      installBridge({
        getWorldbookNames: () => [...books],
        describeWorkshopCharacterLinks: () => ({ cards: [], complete: true }),
        readWorkshopWorldbookSnapshot: (name: string) => books.has(name)
          ? { status: 'present', raw: { entries: {} }, entries: [] }
          : { status: 'absent' },
        deleteWorldbook: async (name: string) => {
          submitted.push(name);
          if (name === first) await pendingDelete;
          books.delete(name);
        },
      });
      const owner: unknown = Reflect.get(window, WORKSHOP_TAVERN_BRIDGE_KEY);
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const session = await openMaintenance(runtime);
      const { modal, childPort, offer } = session;
      const terminal = applyOfferedRepairs(session, 'delete');
      try {
        await vi.waitFor(() => expect(submitted).toEqual([first]));
        if (scenario !== 'owner leaves') {
          installBridge({ getCurrentCharacterName: () => 'Replacement' });
          runtime.registerBridge(registration('release-1'));
        }
        if (scenario !== 'owner stays') getHostLifecycle(window, runtime)!.retireBridge(owner);
        expect(getCloseButton(modal).disabled).toBe(true);
        finishDelete();
        if (scenario === 'owner stays') {
          await expect(terminal).resolves.toMatchObject({ type: 'maintenance-result' });
          expect([...books]).toEqual([]);
        } else {
          await expect(terminal).resolves.toMatchObject({ type: 'failure', code: 'partial-apply', partial: true });
          expect([...books]).toEqual([second]);
        }
        expect(getCloseButton(modal).disabled).toBe(true);
        acknowledgeMutationTerminal(childPort, offer);
        await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(false));
        if (scenario === 'owner leaves after replacement queued') {
          const next = await openMaintenance(runtime);
          expect(next.inspection).toMatchObject({ currentCard: { displayName: 'Replacement' }, records: [] });
        }
      } finally {
        finishDelete();
      }
    },
  );

  it('supersedes content at mutation start and rescans after a partial failure', async () => {
    const controller = deferControllerMutation('partial-failure');
    const readback = captureApplyReadbackHooks();
    const firstCharacter = runtimeCharacter('写入前角色', 'before-partial');
    const secondCharacter = runtimeCharacter('部分写入后角色', 'after-partial');
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    )
      .mockReturnValueOnce(Effect.succeed(runtimeContent([firstCharacter])))
      .mockReturnValueOnce(Effect.succeed(runtimeContent([secondCharacter])));
    const entryStates: Event[] = [];
    const onEntryState = (event: Event) => { entryStates.push(event); };
    let notifyChatChanged: () => void = () => {
      throw new TypeError('Character listener is unavailable');
    };
    let hostChatListenerCaptured = false;
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    try {
      installBridge({
        captureChatChanged(listener) {
          if (!hostChatListenerCaptured) {
            hostChatListenerCaptured = true;
            notifyChatChanged = listener;
          }
        },
      });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const initialEntries = await runtime.api.getEntry();
      expect(initialEntries.data.entries[0]?.displayName).toBe('写入前角色');
      expect(reader).toHaveBeenCalledOnce();
      expect(entryStates).toHaveLength(1);

      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      const closeButton = getCloseButton(modal);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));

      const pendingEntries = runtime.api.getEntry();
      const pendingImages = runtime.api.getImages();
      await expectPromisePending(pendingEntries);
      await expectPromisePending(pendingImages);
      readback.start();
      notifyChatChanged();
      await Promise.resolve();
      expect(reader).toHaveBeenCalledOnce();

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await expect(terminal).resolves.toMatchObject({
        type: 'failure',
        code: 'partial-apply',
        partial: true,
      });

      const [entries, images] = await Promise.all([
        pendingEntries,
        pendingImages,
      ]);
      expect(entries.data.entries[0]?.displayName).toBe('部分写入后角色');
      expect(Object.keys(images.data.entities)).toEqual(['部分写入后角色']);
      expect(reader).toHaveBeenCalledTimes(2);
      expect(entryStates).toHaveLength(2);
      acknowledgeMutationTerminal(childPort, offer);
    } finally {
      window.removeEventListener(
        WORKSHOP_ENTRY_INDEX_STATE_EVENT,
        onEntryState,
      );
      controller.finishMutationIfPending();
    }
  });

  it('coalesces a post-terminal chat change into one fresh scan after ACK', async () => {
    const controller = deferControllerMutation();
    const firstCharacter = runtimeCharacter('终态扫描角色甲', 'terminal-a');
    const secondCharacter = runtimeCharacter('ACK 后角色乙', 'terminal-b');
    type RuntimeEntities = Effect.Success<ReturnType<
      typeof workshopController.readWorkshopTavernRuntimeContent
    >>;
    let finishTerminalScan!: (entities: RuntimeEntities) => void;
    const terminalScan = new Promise<RuntimeEntities>((resolve) => {
      finishTerminalScan = resolve;
    });
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    )
      .mockReturnValueOnce(Effect.succeed(runtimeContent([firstCharacter])))
      .mockReturnValueOnce(fromAsync(() => terminalScan))
      .mockReturnValueOnce(Effect.succeed(runtimeContent([secondCharacter])));
    let notifyChatChanged: () => void = () => {
      throw new TypeError('Character listener is unavailable');
    };
    let hostChatListenerCaptured = false;
    const entryStates: Event[] = [];
    const onEntryState = (event: Event) => { entryStates.push(event); };
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    try {
      installBridge({
        captureChatChanged(listener) {
          if (!hostChatListenerCaptured) {
            hostChatListenerCaptured = true;
            notifyChatChanged = listener;
          }
        },
      });
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const initialEntries = await runtime.api.getEntry();
      expect(initialEntries.data.entries[0]?.displayName).toBe('终态扫描角色甲');

      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      const closeButton = getCloseButton(modal);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));
      const pendingEntries = runtime.api.getEntry();
      await expectPromisePending(pendingEntries);

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      expect(reader).toHaveBeenCalledTimes(2);

      notifyChatChanged();
      finishTerminalScan(runtimeContent([firstCharacter]));
      await expectPromisePending(pendingEntries);
      expect(entryStates).toHaveLength(1);

      acknowledgeMutationTerminal(childPort, offer);
      const finalEntries = await pendingEntries;
      expect(finalEntries.data.entries[0]?.displayName).toBe('ACK 后角色乙');
      expect(reader).toHaveBeenCalledTimes(3);
      expect(entryStates).toHaveLength(2);
      await Promise.resolve();
      expect(reader).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener(
        WORKSHOP_ENTRY_INDEX_STATE_EVENT,
        onEntryState,
      );
      controller.finishMutationIfPending();
    }
  });

  it('keeps the current snapshot after a failure that never enters mutation', async () => {
    const controller = deferControllerMutation();
    const character = runtimeCharacter('未写入角色', 'preflight-failure');
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    ).mockReturnValue(Effect.succeed(runtimeContent([character])));
    try {
      installBridge();
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const initialEntries = await runtime.api.getEntry();

      runtime.open();
      const { childPort, offer } = await connectOpenModal();
      childPort.postMessage(workshopTavernFrameMessageCodec.encode({
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId: offer.channelId,
        sessionNonce: offer.sessionNonce,
        type: 'cancel',
        actionId: 'action_preflight_failure_0123456789',
      }));
      await vi.waitFor(() => {
        expect(controller.handle.mock.calls.some(([input]) => (
          (input as WorkshopTavernFrameMessage).type === 'cancel'
        ))).toBe(true);
      });

      expect(reader).toHaveBeenCalledOnce();
      await expect(runtime.api.getEntry()).resolves.toBe(initialEntries);
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('terminalizes the runtime during mutation and cleans up after the ACK', async () => {
    const controller = deferControllerMutation();
    let settle!: () => void;
    const settlement = new Promise<void>(resolve => { settle = resolve; });
    vi.spyOn(workshopController.WorkshopTavernController.prototype, 'whenIdle')
      .mockReturnValue(settlement);
    const displayName = '宿主角色乙';
    const character = runtimeCharacter(displayName, 'mutation-uninstall');
    const reader = vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    ).mockReturnValue(Effect.succeed(runtimeContent([character])));
    try {
      installBridge();
      const runtime = installWorkshopTavernHost(registration('release-1'));
      const publicApi = runtime.api;
      await expect(publicApi.getImages()).resolves.toMatchObject({
        data: { entities: { [displayName]: expect.any(Object) } },
      });
      const installedSeed = await findInstalledLegacySeed(
        runtime.characters,
        displayName,
      );
      (window as unknown as Record<string, unknown>)[
        DAOYUAN_WORKSHOP_PUBLIC_API_KEY
      ] = publicApi;

      runtime.open();
      const { modal, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      const closeButton = getCloseButton(modal);
      await vi.waitFor(() => expect(closeButton.disabled).toBe(true));

      installBridge();
      const deferredBridge = (window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY];
      runtime.registerBridge(registration('release-1'));
      const pendingEntries = publicApi.getEntry();
      const pendingImages = publicApi.getImages();
      await expectPromisePending(pendingEntries);
      await expectPromisePending(pendingImages);

      runtime.uninstall();
      expect(runtime.lifecycle.getState()).toBe('disposing');
      expect((window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY]).toBe(deferredBridge);

      expect((window as unknown as Record<string, unknown>)[
        WORKSHOP_TAVERN_RUNTIME_KEY
      ]).toBe(runtime);
      expect((window as unknown as Record<string, unknown>)[
        DAOYUAN_WORKSHOP_PUBLIC_API_KEY
      ]).toBe(publicApi);
      expect(() => runtime.registerBridge(registration('release-3')))
        .toThrow(expect.objectContaining({ reason: 'disposing' }));
      await expect(pendingEntries).rejects.toMatchObject({
        code: 'WORKSHOP_API_STALE',
      });
      await expect(pendingImages).rejects.toMatchObject({
        code: 'WORKSHOP_API_STALE',
      });
      await expect(publicApi.getEntry()).rejects.toMatchObject({
        code: 'WORKSHOP_API_STALE',
      });
      await expect(publicApi.getImages()).rejects.toMatchObject({
        code: 'WORKSHOP_API_STALE',
      });
      publicApi.open();
      expect(document.getElementById(modalId)).toBeNull();
      expect(modal.hidden).toBe(true);
      expect(modal.isConnected).toBe(true);

      vi.resetModules();
      const independentBundle = await import('./host');
      const scansBeforeReplacement = reader.mock.calls.length;
      expect(() => independentBundle.installWorkshopTavernHost(registration('release-3')))
        .toThrow(expect.objectContaining({ reason: 'disposing' }));
      expect(reader).toHaveBeenCalledTimes(scansBeforeReplacement);
      expect((window as unknown as Record<string, unknown>)[
        WORKSHOP_TAVERN_RUNTIME_KEY
      ]).toBe(runtime);
      expect(document.getElementById(modalId)).toBeNull();

      const terminal = waitForMutationTerminal(childPort);
      controller.finishMutation();
      await terminal;
      expect(modal.isConnected).toBe(true);
      acknowledgeMutationTerminal(childPort, offer);

      await vi.waitFor(() => expect(closeButton).toBeEnabled());
      expect(runtime.lifecycle.getState()).toBe('disposing');
      expect(modal.isConnected).toBe(true);
      settle();
      await vi.waitFor(() => expect(modal.isConnected).toBe(false));
      expect(childPort.peer?.closed).toBe(true);
      expect(runtime.lifecycle.getState()).toBe('disposed');
      expect((window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_RUNTIME_KEY]).toBeUndefined();
      expect((window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_BRIDGE_KEY]).toBeUndefined();
      await expect(runtime.characters.randLegacy(installedSeed)).resolves.toBeNull();
      expect(document.getElementById('daoyuan-workshop-host-styles')).toBeNull();

      installBridge();
      const replacement = independentBundle.installWorkshopTavernHost(registration('release-3'));
      expect(replacement).not.toBe(runtime);
      expect(replacement.api).not.toBe(publicApi);
      expect((window as unknown as Record<string, unknown>)[
        WORKSHOP_TAVERN_RUNTIME_KEY
      ]).toBe(replacement);
    } finally {
      controller.finishMutationIfPending();
      settle();
    }
  });

  it('creates a new singleton after terminal uninstall', async () => {
    installBridge();
    document.documentElement.dataset.theme = 'light';
    const first = installWorkshopTavernHost(registration('release-1'));
    (window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ] = first.api;
    const second = installWorkshopTavernHost(registration('release-1'));
    const runtime = (window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ];

    expect(second).toBe(first);
    expect(runtime).toBe(first);
    expect(first.lifecycle.registration).toEqual(registration('release-1'));
    expect(first.lifecycle.getState()).toBe('active');
    expect((window as unknown as Record<string, unknown>).DaoYuanWorkshop)
      .toBeUndefined();
    expect((window as unknown as Record<string, unknown>).workshop)
      .toBeUndefined();

    const { open: retainedOpen } = first.api;
    first.uninstall();
    retainedOpen();
    expect(document.getElementById(modalId)).toBeNull();
    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBeUndefined();
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBeUndefined();
    expect(() => first.registerBridge(registration('release-3')))
      .toThrow(expect.objectContaining({ reason: 'disposed' }));


    installBridge();
    const replacement = installWorkshopTavernHost(registration('release-3'));
    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBe(replacement);
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBeUndefined();
    expect(replacement).not.toBe(first);
    expect(replacement.api).not.toBe(first.api);

    document.documentElement.dataset.theme = 'dark';
    replacement.api.open();
    const modal = document.getElementById(modalId)!;
    await vi.waitFor(() => expect(modal.getAttribute('data-theme')).toBe('dark'));

    replacement.close();
    replacement.open();
    const frame = await findWorkshopFrame();
    expect(new URL(frame.src).searchParams.get('theme')).toBe('dark');
  });

  it('settles pending and future retained content reads on uninstall', async () => {
    type RuntimeEntities = Effect.Success<ReturnType<
      typeof workshopController.readWorkshopTavernRuntimeContent
    >>;
    let finishScan!: (entities: RuntimeEntities) => void;
    const scan = new Promise<RuntimeEntities>((resolve) => {
      finishScan = resolve;
    });
    vi.spyOn(
      workshopController,
      'readWorkshopTavernRuntimeContent',
    ).mockReturnValueOnce(fromAsync(() => scan));
    const staleCharacter = runtimeCharacter('过期角色', 'stale');
    const referenceRuntime = createWorkshopContentRuntime();
    referenceRuntime.replaceContent([
      staleCharacter,
    ], window.location.origin, runtimeContent([]).builtins);
    const staleSeed = await findInstalledLegacySeed(
      {
        rand: (seed) => runPromise(referenceRuntime.characters.rand(seed)),
        randLegacy: (seed) => runPromise(referenceRuntime.characters.randLegacy(seed)),
      },
      staleCharacter.displayName,
    );
    installBridge();
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const pendingEntries = runtime.api.getEntry();
    const pendingImages = runtime.api.getImages();
    await expectPromisePending(pendingEntries);
    await expectPromisePending(pendingImages);

    runtime.uninstall();

    await expect(pendingEntries).rejects.toMatchObject({
      code: 'WORKSHOP_API_STALE',
    });
    await expect(pendingImages).rejects.toMatchObject({
      code: 'WORKSHOP_API_STALE',
    });
    await expect(runtime.api.getEntry()).rejects.toMatchObject({
      code: 'WORKSHOP_API_STALE',
    });
    await expect(runtime.api.getImages()).rejects.toMatchObject({
      code: 'WORKSHOP_API_STALE',
    });
    finishScan(runtimeContent([staleCharacter]));
    await Promise.resolve();
    await expect(runtime.characters.randLegacy(staleSeed)).resolves.toBeNull();
  });

  it.each(historicalWorkshopRuntimes())('leaves historical $commit globals intact on direct installation', ({ runtime, publicApi }) => {
    installBridge();
    const target = window as unknown as Record<string, unknown>;
    target[WORKSHOP_TAVERN_RUNTIME_KEY] = runtime;
    target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY] = publicApi;
    const bridge = target[WORKSHOP_TAVERN_BRIDGE_KEY];
    expect(() => installWorkshopTavernHost(registration('release-1')))
      .toThrow(expect.objectContaining({ reason: 'legacy' }));
    expect(target[WORKSHOP_TAVERN_RUNTIME_KEY]).toBe(runtime);
    expect(target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY]).toBe(publicApi);
    expect(target[WORKSHOP_TAVERN_BRIDGE_KEY]).toBe(bridge);
    expect(document.getElementById(modalId)).toBeNull();
  });

  it('preserves foreign replacement globals and their listeners during final disposal', () => {
    installBridge();
    const runtime = installWorkshopTavernHost(registration('release-1'));
    const target = window as unknown as Record<string, unknown>;
    const foreignRuntime = Object.freeze({});
    const foreignApi = Object.freeze({});
    const foreignBridge = Object.freeze({});
    target[WORKSHOP_TAVERN_RUNTIME_KEY] = foreignRuntime;
    target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY] = foreignApi;
    target[WORKSHOP_TAVERN_BRIDGE_KEY] = foreignBridge;
    const listener = vi.fn();
    window.addEventListener('message', listener);
    try {
      runtime.uninstall();
      expect(runtime.lifecycle.getState()).toBe('disposed');
      expect(target[WORKSHOP_TAVERN_RUNTIME_KEY]).toBe(foreignRuntime);
      expect(target[DAOYUAN_WORKSHOP_PUBLIC_API_KEY]).toBe(foreignApi);
      expect(target[WORKSHOP_TAVERN_BRIDGE_KEY]).toBe(foreignBridge);
      window.dispatchEvent(new MessageEvent('message', { data: null }));
      expect(listener).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('message', listener);
    }
  });

  it('fails closed when either runtime global is already owned', () => {
    installBridge();
    (window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ] = Object.freeze({ getImages: async () => Object.freeze({}) });

    expect(() => installWorkshopTavernHost(registration('release-1')))
      .toThrow(expect.objectContaining({ reason: 'foreign' }));
    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBeUndefined();
    expect(document.getElementById(modalId)).toBeNull();
  });

  it('leaves no host side effects when a disposed runtime is retained', () => {
    installBridge();
    const runtime = installWorkshopTavernHost(registration('release-1'));
    runtime.uninstall();
    const foreignPublicApi = Object.freeze({
      getImages: async () => Object.freeze({}),
    });
    const addEventListener = vi.spyOn(window, 'addEventListener');
    (window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ] = foreignPublicApi;

    expect(() => runtime.registerBridge(registration('release-2')))
      .toThrow(expect.objectContaining({ reason: 'disposed' }));

    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBeUndefined();
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(foreignPublicApi);
    expect(document.getElementById(modalId)).toBeNull();
    expect(document.getElementById('daoyuan-workshop-host-styles')).toBeNull();
    expect(addEventListener).not.toHaveBeenCalled();
  });

  it.each([
    { releaseId: 'release-2' },
    { channel: 'prod' as const },
    { workshopOrigin: 'https://other.example.com' },
  ])('rejects a different loaded identity before touching an open session: %j', async (patch) => {
    const runtime = openWorkshopHost();
    const frame = await findWorkshopFrame();
    const incoming = { ...registration('release-1'), ...patch };
    expect(() => runtime.registerBridge(incoming))
      .toThrow(expect.objectContaining({ reason: 'different-release' }));
    expect(() => installWorkshopTavernHost(incoming))
      .toThrow(expect.objectContaining({ reason: 'different-release' }));
    expect(document.querySelector(`#${modalId} iframe`)).toBe(frame);
    expect((window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_RUNTIME_KEY]).toBe(runtime);
  });

  it('rejects a rebuilt local controller before changing its open session', async () => {
    installBridge();
    const initial = { ...registration('local'), buildId: 'build-1' };
    const runtime = installWorkshopTavernHost(initial);
    runtime.open();
    const frame = await findWorkshopFrame();
    const rebuilt = { ...initial, buildId: 'build-2' };
    expect(() => runtime.registerBridge(rebuilt))
      .toThrow(expect.objectContaining({ reason: 'different-release' }));
    expect(() => installWorkshopTavernHost(rebuilt))
      .toThrow(expect.objectContaining({ reason: 'different-release' }));
    expect(document.querySelector(`#${modalId} iframe`)).toBe(frame);
    expect((window as unknown as Record<string, unknown>)[WORKSHOP_TAVERN_RUNTIME_KEY]).toBe(runtime);
  });

  it('keeps the loaded controller identity across same-release bootstrap reruns', async () => {
    const api = openWorkshopHost();

    const modal = document.getElementById(modalId);
    expect(modal?.hidden).toBe(false);
    expect(await findWorkshopFrame()).toBeInTheDocument();

    api.registerBridge(registration('release-1'));
    expect(modal?.hidden).toBe(false);
    expect(modal?.querySelector('iframe')).toBeNull();
    expect(modal?.textContent).toContain(tavernText('The controller reloaded. Reload this session to continue.'));
    const reload = screen.getByRole('button', { name: tavernText('Reload') });
    reload.click();
    const reloadedFrame = await findWorkshopFrame();
    const frameWindow = stubIframeWindow(reloadedFrame);
    reloadedFrame.dispatchEvent(new Event('load'));
    const offer = workshopTavernHostMessageCodec.decode(frameWindow.delivered[0]!.message).data;
    expect(offer).toMatchObject({
      type: 'ready',
      releaseId: 'release-1',
    });
  });

  it('resumes reporting only after a fresh connection on same-release reinjection', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBridge();
    const api = installWorkshopTavernHost(registration('release-1'), window, null, reportingDsn);
    api.open();
    const { frameWindow, offer } = await connectOpenModal();
    dispatchFrameMessage(frameWindow, workshopTavernReportingMessageCodec.encode({
      source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
      type: 'consent',
      connectionActionId: offer.actionId,
      channelId: offer.channelId,
      sessionNonce: offer.sessionNonce,
      enabled: true,
    }));
    reportObservedFailure('before reinjection');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual(['before reinjection']));

    installWorkshopTavernHost(registration('release-1'), window, null, reportingDsn);
    reportObservedFailure('during reconnection');
    await flushSentryDelivery();
    expect(sentErrorMessages()).toEqual(['before reinjection']);
    screen.getByRole('button', { name: tavernText('Reload') }).click();
    const next = await connectOpenModal();
    dispatchFrameMessage(next.frameWindow, workshopTavernReportingMessageCodec.encode({
      source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
      type: 'consent',
      connectionActionId: next.offer.actionId,
      channelId: next.offer.channelId,
      sessionNonce: next.offer.sessionNonce,
      enabled: true,
    }));
    reportObservedFailure('after reconnection');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual([
      'before reinjection', 'after reconnection',
    ]));
  });

  it('does not revoke active consent when a mismatched install is rejected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installBridge();
    const api = installWorkshopTavernHost(registration('release-1'), window, null, reportingDsn);
    api.open();
    const { frameWindow, offer } = await connectOpenModal();
    dispatchFrameMessage(frameWindow, workshopTavernReportingMessageCodec.encode({
      source: WORKSHOP_TAVERN_REPORTING_MESSAGE_SOURCE,
      type: 'consent',
      connectionActionId: offer.actionId,
      channelId: offer.channelId,
      sessionNonce: offer.sessionNonce,
      enabled: true,
    }));
    reportObservedFailure('before rejected install');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual(['before rejected install']));

    expect(() => installWorkshopTavernHost(registration('release-2'), window, null, null))
      .toThrow(expect.objectContaining({ reason: 'different-release' }));
    reportObservedFailure('after rejected install');
    await vi.waitFor(() => expect(sentErrorMessages()).toEqual([
      'before rejected install', 'after rejected install',
    ]));
    expect(screen.getByRole('dialog')).toBeInstanceOf(HTMLElement);
  });

  it('cleans the connected character-change listener on hot reload', async () => {
    const stopped: string[] = [];
    installBridge({ onStop: () => stopped.push('stopped') });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();

    await connectOpenModal();

    api.registerBridge(registration('release-1'));

    expect(stopped.length).toBeGreaterThan(0);
  });

  it('reports a bridge that cannot unsubscribe and still subscribes to its replacement on hot reload', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let subscriptions = 0;
    installBridge({
      captureChatChanged: () => { subscriptions += 1; },
      onStop: () => { throw new Error('stale bridge cannot unsubscribe'); },
    });
    const api = installWorkshopTavernHost(registration('release-1'));
    api.open();
    await connectOpenModal();
    const before = subscriptions;

    api.registerBridge(registration('release-1'));

    const unsubscriptions = consoleError.mock.calls
      .filter(([, error]) => (error as Error | undefined)?.message === 'stale bridge cannot unsubscribe')
      .map(([label]) => String(label).replace(/ \[trace=[0-9a-f]+\]$/u, ''));
    expect(unsubscriptions).toEqual(expect.arrayContaining([
      '[DaoYuan Workshop] Tavern lifecycle unsubscription failed',
      '[DaoYuan Workshop] Tavern content runtime lifecycle unsubscription failed',
    ]));
    expect(subscriptions).toBeGreaterThan(before);
  });


});

describe('Workshop Tavern session lifetime', () => {
  it('opens the frame and raises the defect when the regional probe rejects', async () => {
    const defect = new TypeError('probe exploded');
    vi.spyOn(regionalAvailability, 'probeRegionalAvailability').mockRejectedValueOnce(defect);
    // The page's global error handler (Sentry's included) receives defects.
    const reportError = vi.fn<(error: unknown) => void>();
    vi.stubGlobal('reportError', reportError);

    openWorkshopHost();

    await expect(findWorkshopFrame()).resolves.toBeInstanceOf(HTMLIFrameElement);
    expect(reportError.mock.calls).toEqual([[expect.objectContaining({ _tag: 'RegionalProbeFailed', cause: defect })]]);
  });

  // Pins existing behavior: a navigation fails the connection and requests
  // are dropped while a mutation is pending, and the re-offer ended at handshake.
  it('keeps an uninstalled runtime from offering a connection while its last write settles', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const controller = deferControllerMutation();
    try {
      const runtime = openWorkshopHost();
      const { modal, iframe, frameWindow, childPort, offer } = await connectOpenModal();
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      runtime.uninstall();
      const channels = FakeMessageChannel.instances.length;
      frameWindow.forgetDelivered();

      // The page navigates and asks for a connection, as a shipped page would after a reload.
      iframe.dispatchEvent(new Event('load'));
      requestConnection(frameWindow);
      await clock.advance('1 minute');

      expect(frameWindow.hostMessagesOf('ready')).toEqual([]);
      expect(FakeMessageChannel.instances).toHaveLength(channels);
      expect(runtime.lifecycle.getState()).toBe('disposing');
      // The navigation interrupted the connection; the write still settles.
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('frame loading'), expect.objectContaining({ code: 'frame-load-invalid' }));
    } finally {
      controller.finishMutationIfPending();
    }
  });

  it('closes every timer, port and frame of a session with it', async () => {
    const runtime = openWorkshopHost();
    const { iframe, frameWindow } = await loadOpenModal();
    const offers = () => frameWindow.hostMessagesOf('ready').length;
    await clock.advance(750);
    const offered = offers();

    runtime.close();
    await clock.advance('1 minute');

    expect(offered).toBe(2);
    expect(offers()).toBe(offered);
    expect(iframe.isConnected).toBe(false);
    expect(FakeMessageChannel.instances.every(({ port1 }) => port1.closed)).toBe(true);
    expect(within(document.getElementById(modalId)!).queryByText('connection-timeout')).toBeNull();
  });

  it('reports a controller that cannot invalidate and still closes its session', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('controller invalidation exploded');
    vi.spyOn(workshopController.WorkshopTavernController.prototype, 'invalidate')
      .mockImplementation(() => { throw failure; });
    const runtime = openWorkshopHost();
    const { iframe } = await connectOpenModal();

    runtime.close();
    await clock.advance('1 minute');

    expect(iframe.isConnected).toBe(false);
    expect(FakeMessageChannel.instances.every(({ port1 }) => port1.closed)).toBe(true);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Tavern controller invalidation failed'),
      failure,
    );
  });

  // The mutation latch: an acknowledged mutation holds the session until its
  // controller is idle, and a host write is never aborted. A write that never
  // settles therefore keeps the session and its frame for the page's lifetime,
  // through close and uninstall. This pins the current policy.
  it('keeps the session of an acknowledged mutation while its write never settles', async () => {
    const controller = deferControllerMutation();
    vi.spyOn(workshopController.WorkshopTavernController.prototype, 'whenIdle')
      .mockReturnValue(new Promise<void>(() => undefined));
    try {
      const runtime = openWorkshopHost();
      const { modal, iframe, childPort, offer } = await connectOpenModal();
      const terminal = waitForMutationTerminal(childPort);
      beginDeferredMutation(childPort, offer);
      await vi.waitFor(() => expect(getCloseButton(modal).disabled).toBe(true));
      controller.finishMutation();
      await terminal;
      const acknowledged = hostHandlesNext(childPort);
      acknowledgeMutationTerminal(childPort, offer);
      await acknowledged;

      runtime.close();
      runtime.uninstall();
      await clock.advance('1 hour');

      expect(runtime.lifecycle.getState()).toBe('disposing');
      expect(iframe.isConnected).toBe(true);
    } finally {
      controller.finishMutationIfPending();
    }
  });
});
