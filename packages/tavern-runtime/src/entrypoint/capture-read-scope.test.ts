import { IDBFactory } from 'fake-indexeddb';
import {
  decodeWorkshopTavernSnapshotBytes,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernApplyPlanSchemaV3,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSillyTavernWorkshopAdapter,
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters/silly-tavern';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index/state-event';
import { installWorkshopTavernHost } from '../runtime/host';
import { WORKSHOP_TAVERN_BRIDGE_KEY } from '../runtime/contracts';
import { WorkshopTavernController } from '../controller/controller';
import { inspectManagedWorldbook, readWorkshopTavernRuntimeContent } from '../controller/inventory';
import {
  createWorkshopTavernControlEntry,
  workshopTavernWorldbookName,
} from '../domain/durable-state';

import { HOST_READ_TIMEOUT_MS } from '../host-operations/errors';
import { createObservedTimers, type ObservedTimers } from '../host-operations/__fixtures__/observed-timers';
import { createSillyTavernEmitter } from '../host-operations/__fixtures__/silly-tavern-emitter';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { persistedWorldbookEntry } from './__fixtures__/worldbook-entry';
import { fromAsync } from '../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Settles like a real fetch: an aborted request rejects with the abort reason. */
async function untilSettledOrAborted(
  pending: Promise<void> | undefined,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (pending === undefined || signal === undefined) return pending;
  if (signal.aborted) throw signal.reason as Error;
  let onAbort!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason as Error);
    signal.addEventListener('abort', onAbort);
  });
  try {
    await Promise.race([pending, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

const never = () => new Promise<void>(() => undefined);

/** The page clock of the owner and adapter a test creates; it moves only when the test advances it. */
let clock: ObservedTimers;
beforeEach(() => { clock = createObservedTimers(); });

/**
 * A fetch response whose body is delivered by the test, in the byte slices it
 * chooses, the way a download progresses. Aborting the request errors the body.
 */
function streamedBody(text: string, signal?: AbortSignal) {
  const bytes = new TextEncoder().encode(text);
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let sent = 0;
  // With no queue, the stream pulls only when the reader asks for a chunk it
  // does not have: the reader has taken everything delivered and waits.
  let readerWaiting = false;
  const waiters: (() => void)[] = [];
  const body = new ReadableStream<Uint8Array>({
    start: (started) => {
      controller = started;
      signal?.addEventListener('abort', () => started.error(signal.reason), { once: true });
    },
    pull: () => {
      readerWaiting = true;
      for (const resolve of waiters.splice(0)) resolve();
    },
  }, { highWaterMark: 0 });
  return {
    response: {
      ok: true,
      headers: new Headers({
        'content-length': String(bytes.byteLength),
        'content-encoding': 'gzip',
        'x-response-time': '812.4ms',
      }),
      body,
      json: async (): Promise<unknown> => { throw new Error('a streamed body is read incrementally'); },
    },
    /** Resolves once the reader has taken every delivered chunk and asks for more. */
    readerWaiting: () => (readerWaiting ? Promise.resolve() : new Promise<void>((resolve) => { waiters.push(resolve); })),
    /** Delivers the next `count` bytes, or everything left, and ends the body when it is all sent. */
    deliver: (count = bytes.byteLength) => {
      readerWaiting = false;
      controller.enqueue(bytes.slice(sent, sent + count));
      sent = Math.min(bytes.byteLength, sent + count);
      if (sent === bytes.byteLength) controller.close();
    },
  };
}

type RecordedReadScope = Readonly<{ describeWorkshopReads(): Readonly<{ requests: readonly unknown[] }> }>;

/**
 * `bridge` with the read scopes it opens recorded, so a test can see which
 * owned requests each scope has started or joined.
 */
function recordReadScopes(bridge: Readonly<Record<string, unknown>>) {
  const scopes: RecordedReadScope[] = [];
  const open = bridge.createWorkshopReadScope as (options?: unknown) => RecordedReadScope;
  return {
    scopes,
    bridge: {
      ...bridge,
      createWorkshopReadScope: (options?: unknown) => {
        const scope = open(options);
        scopes.push(scope);
        return scope;
      },
    },
  };
}

type FixtureWorldbook = {
  entries: Record<string, Readonly<Record<string, unknown>>>;
  hostOnly?: { revision: number };
};

function createTavern(fixtureOptions: Readonly<{
  /** Only compatibility cases opt out of the current apply capability. */
  legacyWrites?: boolean;
  beforeResponse?: (pathname: string, body: Record<string, unknown>) => Promise<void>;
  presetApiAvailable?: boolean;
  sessionNamesAvailable?: boolean;
  hostCacheAvailable?: boolean;
  charLore?: readonly unknown[];
  settings?: string;
  worldbookNames?: readonly string[];
  extensionSettings?: Readonly<Record<string, unknown>>;
  preset?: Readonly<Record<string, unknown>>;
  /** Replaces the fetch response for a request, given its JSON text. */
  respond?: (pathname: string, text: string, signal?: AbortSignal) => unknown;
  /** The clock of the owner's timings and the adapter's deadlines; defaults to the test's clock. */
  timers?: TimerPort;
}> = {}) {
  const timers = fixtureOptions.timers ?? clock.port;
  const state = {
    primary: 'First',
    additional: ['First', 'Second'],
    regexes: [{
      id: '123e4567-e89b-42d3-a456-426614174000',
      scriptName: 'Character rule',
      findRegex: '/foo/g',
      replaceString: 'bar',
      placement: [1],
    }] as Record<string, unknown>[],
    worldbooks: new Map<string, FixtureWorldbook>(['First', 'Second'].map((name) => [name, {
      entries: { 1: persistedWorldbookEntry({ content: `${name} content` }) },
      hostOnly: { revision: 1 },
    }])),
    failedPath: '',
    ignoreWorldbookWrites: false,
  };
  // SillyTavern's worldInfoCache: a hit returns a clone; a miss fetches and caches.
  const hostCache = new Map<string, unknown>();
  const events = createSillyTavernEmitter();
  const loadWorldInfo = async (name: string): Promise<unknown> => {
    if (hostCache.has(name)) return structuredClone(hostCache.get(name));
    const response = await (source.fetch as unknown as (
      pathname: string, options: { body: string },
    ) => Promise<{ ok: boolean; json(): Promise<unknown> }>)('/api/worldinfo/get', {
      body: JSON.stringify({ name }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    hostCache.set(name, data);
    return data;
  };
  const memory = {
    additional: [...state.additional],
    worldbookNames: undefined as string[] | undefined,
    ...(fixtureOptions.hostCacheAvailable === false ? {} : { loadWorldInfo }),
    characterId: 1,
    characters: {
      1: {
        avatar: 'character.png',
        json_data: JSON.stringify({ data: { extensions: {
          regex_scripts: state.regexes,
          world: state.primary,
        } } }),
        data: { extensions: {
          regex_scripts: structuredClone(state.regexes),
          world: state.primary,
        } },
      },
    },
    extensionSettings: {
      disabledExtensions: [],
      character_allowed_regex: ['character.png'],
      preset_allowed_regex: {},
      regex: [],
      ...fixtureOptions.extensionSettings,
    },
    getRequestHeaders: () => ({}),
    ...(fixtureOptions.presetApiAvailable === false ? {} : { getPresetManager: () => fixtureOptions.preset ?? null }),
    getOneCharacter: async () => undefined,
    selectCharacterById: async () => undefined,
    reloadCurrentChat: async () => undefined,
    saveSettingsDebounced: () => undefined,
    saveWorldInfo: () => { throw new Error('Unexpected shared save queue call'); },
    eventSource: { emit: events.emit },
    reloadWorldInfoEditor: () => undefined,
  };
  const editor = document.createElement('input');
  editor.id = 'character_json_data';
  editor.value = memory.characters[1].json_data;
  document.body.replaceChildren(editor);
  const requests: { pathname: string; body: Record<string, unknown>; signal?: AbortSignal }[] = [];
  /** Paths of the requests the host has answered, in order. */
  const answered: string[] = [];
  const source = {
    indexedDB: new IDBFactory(),
    document,
    fetch: async (pathname: string, options: { body: string; signal?: AbortSignal }) => {
      const body = JSON.parse(options.body) as Record<string, unknown>;
      const { signal } = options;
      requests.push({ pathname, body, ...(signal === undefined ? {} : { signal }) });
      if (state.failedPath === pathname) return { ok: false };
      let payload: unknown;
      if (pathname === '/api/settings/get') {
        payload = {
          settings: fixtureOptions.settings ?? JSON.stringify({ world_info_settings: { world_info: {
            charLore: fixtureOptions.charLore ?? [{ name: 'character', extraBooks: state.additional }],
          } } }),
          world_names: fixtureOptions.worldbookNames ?? [...state.worldbooks.keys()],
        };
      } else if (pathname === '/api/characters/get') {
        payload = { data: { extensions: {
          regex_scripts: state.regexes,
          world: state.primary,
        } } };
      } else if (pathname === '/api/worldinfo/get') {
        payload = state.worldbooks.get(String(body.name));
      } else if (pathname === '/api/worldinfo/edit') {
        if (!state.ignoreWorldbookWrites) {
          state.worldbooks.set(String(body.name), structuredClone(body.data) as FixtureWorldbook);
        }
        payload = { ok: true };
      } else if (pathname === '/api/settings/save') {
        state.additional = [...memory.additional];
        payload = {};
      } else {
        throw new Error(`Unexpected request: ${pathname}`);
      }
      const response = structuredClone(payload);
      await untilSettledOrAborted(fixtureOptions.beforeResponse?.(pathname, body), signal);
      answered.push(pathname);
      return fixtureOptions.respond?.(pathname, JSON.stringify(response), signal)
        ?? { ok: true, json: async () => response };
    },
    eventOn: events.on,
    eventRemoveListener: events.removeListener,
    getCurrentCharacterId: () => memory.characters[1].avatar,
    getCurrentCharacterName: () => 'Character',
    getCharWorldbookNames: () => ({
      primary: state.primary,
      additional: [...memory.additional],
    }),
    // Helper copies SillyTavern's loaded name list; it does not request settings.
    ...(fixtureOptions.sessionNamesAvailable === false ? {} : {
      getWorldbookNames: () => [...(memory.worldbookNames ?? fixtureOptions.worldbookNames ?? state.worldbooks.keys())],
    }),
    setCurrentCharLorebooks: async (bindings: { additional: readonly string[] }) => {
      memory.additional = [...bindings.additional];
      await source.fetch('/api/settings/save', { method: 'POST', body: '{}' });
      await events.emit('settings_updated');
    },
    SillyTavern: { getContext: () => memory },
  } as unknown as Window;
  const bridge = createWorkshopTavernOwnerBridge(source, undefined, async () => ({
    loadWorldInfo, worldInfoCache: hostCache,
    world_info: { get charLore() { return [{ name: 'character', extraBooks: memory.additional }]; } },
  }), { timers });
  const recorded = recordReadScopes(bridge);
  const adapter = createSillyTavernWorkshopAdapter({
    ...recorded.bridge,
    applyWorldbookWrites: fixtureOptions.legacyWrites ? undefined : bridge.applyWorldbookWrites,
  }, { timers });
  return {
    adapter, bridge, readScopes: recorded.scopes, state, memory, requests, hostCache, source, emit: events.emit,
    get writes() { return requests.filter(({ pathname }) => !pathname.endsWith('/get')); },
    syncCharacter: () => {
      const character = memory.characters[1];
      character.data.extensions.regex_scripts = structuredClone(state.regexes);
      character.json_data = JSON.stringify({ data: character.data });
      editor.value = character.json_data;
    },
    editor,
    answered: (pathname: string) => answered.filter((path) => path === `/api/${pathname}/get`).length,
    count: (pathname: string, name?: string) => requests.filter((request) => (
      request.pathname === `/api/${pathname}/get`
      && (name === undefined || request.body.name === name)
    )).length,
    signals: (pathname: string) => requests
      .filter((request) => request.pathname === `/api/${pathname}/get`)
      .map((request) => request.signal),
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

/** Captures the console line a failure test expects; each test asserts its own. */
function captureConsoleErrors() {
  return vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

const captureFrame = {
  source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId: 'channel_0123456789', sessionNonce: 'session_0123456789',
} as const;

function captureController(tavern: ReturnType<typeof createTavern>, installationId: string) {
  let nextId = 0;
  return new WorkshopTavernController({
    adapter: tavern.adapter,
    artifactVerifier: { verify: () => fromAsync(async () => { throw new Error('Capture does not verify artifacts'); }) },
    ...captureFrame,
    releaseId: 'local-test',
    generation: 1,
    createOpaqueId: () => `opaque_${String(++nextId).padStart(8, '0')}`,
    createInstallationId: () => installationId,
  });
}

describe('Workshop Tavern capture read scope', () => {
  it.each([
    { label: 'managed update' },
    { label: 'null stream with lazy settings readers', lazySettings: true },
    { label: 'primary switch', switchPrimary: true },
    { label: 'acknowledged but unsaved', ignoreWrite: true },
  ])('reads each Worldbook and settings once before and once after an apply: $label', async ({
    switchPrimary = false, ignoreWrite = false, lazySettings = false,
  }) => {
    const errors = captureConsoleErrors();
    const tavern = createTavern({
      respond: (pathname, text) => lazySettings && pathname === '/api/settings/get'
        ? Object.assign(new Response(null), { json: async () => JSON.parse(text) as unknown, text: async () => text })
        : undefined,
    });
    const channelId = 'io_count_channel_012345';
    const sessionNonce = 'io_count_session_012345';
    const controller = new WorkshopTavernController({
      adapter: tavern.adapter,
      artifactVerifier: { verify: (input) => fromAsync(async () => ({
        registry: {
          identity: input.plan.registry,
          validFromEpochMilliseconds: 0,
          expiresAtEpochMilliseconds: 4_102_444_800_000,
          releases: [],
        },
        materials: [],
      })) },
      channelId, sessionNonce, releaseId: 'io-count-test', generation: 1,
    });
    const messages: WorkshopTavernHostMessage[] = [];
    const send = (message: WorkshopTavernFrameMessage) => controller.handle(message, (event) => messages.push(event));
    const base = { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce } as const;
    let action = 0;
    const apply = async (changePrimary = false, changeLedger = false) => {
      await send({ ...base, type: 'capture-snapshot', actionId: `capture_${++action}_0123456789` });
      const captured = messages.at(-1);
      if (captured?.type !== 'snapshot') throw new Error(`Expected snapshot: ${JSON.stringify(captured)}`);
      const snapshot = decodeWorkshopTavernSnapshotBytes(captured.snapshotBytes);
      const primary = snapshot.worldbookEntries.find(({ source }) => source === 'primary');
      if (primary === undefined) throw new Error('Expected primary Worldbook entry');
      const sourcePrimary = changePrimary ? [{ sourceId: primary.sourceId, enabled: primary.entry.enabled }] : [];
      const targetPrimary = changePrimary ? [{ sourceId: primary.sourceId, enabled: !primary.entry.enabled }] : [];
      const plan = workshopTavernApplyPlanSchemaV3.parse({
        kind: 'source-target', snapshotId: snapshot.snapshotId,
        // A new Registry generation rewrites the Ledger, so only the managed Worldbook changes.
        registry: { trustDomain: 'preview', generation: changeLedger ? '2' : '1', indexSha256: 'c'.repeat(64) },
        evidence: [],
        source: { packages: [], cardRegexes: [], primaryWorldbooks: sourcePrimary, cardScripts: [], replacements: [] },
        target: { packages: [], cardRegexes: [], primaryWorldbooks: targetPrimary, cardScripts: [], replacements: [] },
      });
      await send({ ...base, type: 'prepare-apply', actionId: `prepare_${action}_0123456789`, plan,
        registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) }, artifacts: [] });
      const prepared = messages.at(-1);
      if (prepared?.type !== 'prepared') throw new Error(`Expected prepared: ${JSON.stringify(prepared)}`);
      tavern.requests.length = 0;
      await send({ ...base, type: 'apply-prepared', actionId: `apply_${action}_0123456789`, previewId: prepared.previewId });
      return messages.at(-1);
    };

    expect(await apply()).toMatchObject({ type: 'result', partial: false });
    const first = structuredClone(tavern.state.worldbooks.get('First')!);
    tavern.state.ignoreWorldbookWrites = ignoreWrite;
    const outcome = await apply(switchPrimary, !switchPrimary);
    expect(outcome).toMatchObject(ignoreWrite ? {
      type: 'failure', code: 'partial-apply', partial: true,
      evidence: {
        persistence: { completion: 'unknown', confirmedWriteCount: 0,
          writes: [{ target: 'managed-worldbook', outcome: 'unknown' }] },
        verification: { status: 'mismatch' },
      },
    } : { type: 'result', partial: false });

    const managed = [...tavern.state.worldbooks.keys()].find((name) => name.startsWith('DaoYuan Workshop · '));
    if (managed === undefined) throw new Error('Expected installed managed Worldbook');
    const writes = tavern.writes;
    expect(writes.map(({ body }) => body.name)).toEqual(switchPrimary ? ['First'] : [managed]);
    const firstWrite = tavern.requests.indexOf(writes[0]!);
    const lastWrite = tavern.requests.indexOf(writes.at(-1)!);
    expect(tavern.requests.slice(firstWrite, lastWrite + 1).filter(({ pathname }) => pathname.endsWith('/get'))).toEqual([]);
    for (const phase of [tavern.requests.slice(0, firstWrite), tavern.requests.slice(lastWrite + 1)]) {
      expect(phase.filter(({ pathname }) => pathname === '/api/settings/get')).toHaveLength(1);
      expect(phase.filter(({ pathname }) => pathname === '/api/characters/get')).toHaveLength(1);
      expect(phase.filter(({ pathname }) => pathname === '/api/worldinfo/get').map(({ body }) => body.name).sort())
        .toEqual(['First', managed].sort());
    }
    expect(tavern.state.worldbooks.get('First')).toEqual(switchPrimary ? {
      ...first, entries: { ...first.entries, 1: { ...first.entries[1], disable: true } },
    } : first);
    if (outcome?.type === 'result') {
      expect(decodeWorkshopTavernSnapshotBytes(outcome.snapshotBytes).installation).toMatchObject({ revision: switchPrimary ? 1 : 2, packages: [] });
    }
    if (ignoreWrite) {
      expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern prepared apply failed'), expect.anything());
    } else expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ['invalid settings JSON', { settings: '{' }, 'settings-json-invalid'],
    ['invalid settings shape', { settings: '{}' }, 'settings-response-invalid'],
    ['duplicate current binding records', { charLore: [
      { name: 'character', extraBooks: [] }, { name: 'character', extraBooks: [] },
    ] }, 'character-binding-record-duplicate'],
    ['invalid current binding record', { charLore: [{ name: 'character', extraBooks: null }] }, 'character-bindings-invalid'],
    ['unsynchronized current bindings', { charLore: [{ name: 'character', extraBooks: [] }] }, 'character-bindings-unsynchronized'],
  ] as const)('identifies %s without changing the read-only failure', async (_label, options, reason) => {
    const tavern = createTavern(options);
    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason },
    });
    expect(tavern.writes).toEqual([]);
  });

  it('identifies a deleted bound installation without silently repairing bindings', async () => {
    const tavern = createTavern();
    const deleted = 'DaoYuan Workshop · deleted';
    tavern.state.additional.push(deleted);
    tavern.memory.additional.push(deleted);
    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'worldbook-binding-missing' },
    });
    expect(tavern.state.additional).toContain(deleted);
    expect(tavern.writes).toEqual([]);
  });

  it('reads current content despite unrelated unusable or duplicate index names', async () => {
    const tavern = createTavern({
      worldbookNames: ['First', 'Second', 'Third party\u0000', 'Duplicate', 'Duplicate'],
    });
    const reader = tavern.adapter.createReadScope();
    expect((await runPromise(reader.scanOwnership())).bindings.primary).toBe('First');
    expect((await runPromise(reader.readWorldbook('First'))).entries[0])
      .toMatchObject({ content: 'First content' });
    expect(tavern.count('worldinfo')).toBe(1);
    expect(tavern.writes).toEqual([]);
  });

  it('captures a stored entry without recursion switches through the owner bridge', async () => {
    const tavern = createTavern();
    const { excludeRecursion, preventRecursion, ...stored } = persistedWorldbookEntry();
    void excludeRecursion;
    void preventRecursion;
    tavern.state.worldbooks.set('First', { entries: { 1: stored }, hostOnly: { revision: 1 } });

    const { entries } = await runPromise(tavern.adapter.createReadScope().readWorldbook('First'));

    expect(entries[0]?.recursion).toMatchObject({ preventIncoming: false, preventOutgoing: false });
  });

  it('rejects a stored at_depth entry without a depth through the owner bridge', async () => {
    const tavern = createTavern();
    const { depth, ...stored } = persistedWorldbookEntry();
    void depth;
    tavern.state.worldbooks.set('First', { entries: { 1: stored }, hostOnly: { revision: 1 } });

    await expect(runPromise(tavern.adapter.createReadScope().readWorldbook('First'))).rejects.toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry',
        reason: 'source-worldbook-ledger-mismatch',
      },
    });
  });

  it('skips third-party entries the owner bridge cannot order or project', async () => {
    const tavern = createTavern();
    const { position, ...noPosition } = persistedWorldbookEntry({ uid: 356, comment: 'Third-party', displayIndex: 2 });
    void position;
    const { displayIndex, ...unordered } = persistedWorldbookEntry({ uid: 'x', comment: 'Unordered' });
    void displayIndex;
    tavern.state.worldbooks.set('First', {
      entries: {
        ok: persistedWorldbookEntry(),
        malformed: noPosition,
        unordered,
        scalar: 'not an entry' as unknown as Readonly<Record<string, unknown>>,
      },
      hostOnly: { revision: 1 },
    });

    const projection = await runPromise(tavern.adapter.createReadScope()
      .readWorldbook('First', { skipUnusableEntries: true }));

    expect(projection.entries.map(({ uid }) => uid)).toEqual([1]);
    expect(projection.unusableItems).toEqual([
      { position: 2, id: 356, name: 'Third-party', enabled: true },
      { position: 3, id: null, name: 'Unordered', enabled: true },
      { position: 4, id: null, name: null, enabled: null },
    ]);
    expect(tavern.writes).toEqual([]);
  });

  it.each([{}, { id: '' }, { id: null }])('distinguishes a host-assigned Regex ID from a content edit for %j', async (id) => {
    const tavern = createTavern();
    const stored = { ...id, scriptName: 'No ID', findRegex: '/x/', replaceString: 'saved' };
    tavern.state.regexes = [stored];
    tavern.syncCharacter();
    const liveRule = tavern.memory.characters[1].data.extensions.regex_scripts[0]!;
    liveRule.id = '485fe226-4992-4d30-91dc-4655da21f860';

    const capture = await runPromise(tavern.adapter.createReadScope().captureCharacterRegexes());

    expect(capture.rawRegexes).toStrictEqual([stored]);
    expect(capture.regexes).toEqual([]);
    expect(capture.unusableItems).toEqual([{ position: 1, id: null, name: 'No ID', enabled: true }]);

    liveRule.replaceString = 'local edit';
    await expect(runPromise(tavern.adapter.createReadScope().captureCharacterRegexes())).rejects.toMatchObject({
      diagnostic: { reason: 'character-regexes-unsynchronized' },
    });
  });

  it('rejects a user-entered ID on a Regex whose stored ID is empty', async () => {
    const tavern = createTavern();
    tavern.state.regexes = [{ id: '', scriptName: 'Third-party' }];
    tavern.syncCharacter();
    tavern.memory.characters[1].data.extensions.regex_scripts[0]!.id = 'local-id';

    await expect(runPromise(tavern.adapter.createReadScope().captureCharacterRegexes())).rejects.toMatchObject({
      diagnostic: { reason: 'character-regexes-unsynchronized' },
    });
  });

  it('keeps a control entry without recursion switches usable in the ownership scan', async () => {
    const tavern = createTavern();
    const name = 'DaoYuan Workshop · absent switches';
    const control = createWorkshopTavernControlEntry('binding', 7, {
      kind: 'character-binding',
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      characterId: 'character.png',
    });
    const { excludeRecursion, preventRecursion, ...stored } = persistedWorldbookEntry({
      uid: control.uid, comment: control.name, extra: control.extra, disable: true, content: '',
    });
    void excludeRecursion;
    void preventRecursion;
    tavern.state.additional.push(name);
    tavern.memory.additional.push(name);
    tavern.state.worldbooks.set(name, { entries: { control: stored }, hostOnly: { revision: 1 } });

    const scan = await runPromise(tavern.adapter.createReadScope().scanOwnership());

    expect(scan.ownershipWorldbooks.find((book) => book.name === name)?.controls)
      .toMatchObject([{ kind: 'binding', status: 'valid' }]);
  });

  it.each(['First', 'DaoYuan Workshop · duplicate'])(
    'rejects duplicate names for a current read target: %s', async (name) => {
      const tavern = createTavern({ worldbookNames: ['First', name, name] });
      await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).rejects.toMatchObject({
        diagnostic: { stage: 'ownership-scan', field: 'worldbook-names' },
      });
      await expect(runPromise(tavern.adapter.readWorldbook(name))).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
      expect(tavern.count('worldinfo')).toBe(0);
      expect(tavern.writes).toEqual([]);
    },
  );

  it.each(['', 'Invalid\u0000'])(
    'rejects an invalid directly addressed worldbook name: %j', async (name) => {
      const tavern = createTavern({ worldbookNames: [name] });
      const read = tavern.bridge.readWorkshopWorldbookSnapshot as (name: string) => Promise<unknown>;
      await expect(read(name)).rejects.toThrow();
      expect(tavern.count('worldinfo')).toBe(0);
    },
  );

  it('reads global Regex without requiring unrelated execution settings', async () => {
    const tavern = createTavern({ extensionSettings: {
      disabledExtensions: null, character_allowed_regex: null, preset_allowed_regex: null,
      regex: [{ id: 'global', scriptName: 'Global', placement: [1] }],
    } });
    expect(await runPromise(tavern.adapter.readGlobalRegexes())).toEqual({
      locators: [{ scope: 'global', position: 1, id: 'global', name: 'Global', enabled: true }], unusableItems: [],
    });
    expect((await runPromise(tavern.adapter.readEnvironment())).coverage.regexExecution).toBe(false);
  });

  it('reads active preset Regex independently of global Regex and execution settings', async () => {
    const tavern = createTavern({
      extensionSettings: { regex: 'invalid', preset_allowed_regex: null },
      preset: {
        apiId: 'test-api', getSelectedPresetName: () => 'Active',
        readPresetExtensionField: () => [{ id: 'preset', scriptName: 'Preset', placement: [2] }],
      },
    });
    expect(await runPromise(tavern.adapter.readPresetRegexes())).toEqual({
      locators: [{ scope: 'preset', position: 1, id: 'preset', name: 'Preset', enabled: true }], unusableItems: [],
    });
    await expect(runPromise(tavern.adapter.readGlobalRegexes())).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
  });

  /** One capture through the real owner bridge, adapter and controller. */
  async function captureSnapshot(tavern: ReturnType<typeof createTavern>) {
    const controller = captureController(tavern, '123e4567-e89b-42d3-a456-426614174001');
    const emitted: WorkshopTavernHostMessage[] = [];
    await controller.handle({
      ...captureFrame, type: 'capture-snapshot', actionId: 'action_capture_0001',
    }, (event) => { emitted.push(event); });
    const event = emitted.at(-1);
    if (event?.type !== 'snapshot') throw new TypeError('Expected a snapshot');
    return {
      snapshot: decodeWorkshopTavernSnapshotBytes(event.snapshotBytes),
      wireVersion: (JSON.parse(new TextDecoder().decode(event.snapshotBytes)) as { schemaVersion: number })
        .schemaVersion,
    };
  }

  const externalScopeFixture = (scope: 'global' | 'preset', raw: readonly unknown[]) => (
    scope === 'global'
      ? { extensionSettings: { regex: raw } }
      : { preset: {
          apiId: 'test-api', getSelectedPresetName: () => 'Active', readPresetExtensionField: () => raw,
        } }
  );

  it.each(['global', 'preset'] as const)(
    'accounts for every %s Regex in a capture, unusable ones included',
    async (scope) => {
      const characterRegexId = '123e4567-e89b-42d3-a456-426614174000';
      const tavern = createTavern(externalScopeFixture(scope, [
        { id: characterRegexId, scriptName: 'Unusable', placement: [4] },
        // SillyTavern runs a script whose switch is falsy.
        { id: 'numeric', scriptName: 'Numeric switch', disabled: 0, placement: [1] },
        { id: 'usable', scriptName: 'Usable', placement: [2] },
        // Text the snapshot cannot carry costs only its own item.
        { id: '\ud83d', scriptName: 'Surrogate \ud83d', placement: [1] },
      ]));

      const { snapshot, wireVersion } = await captureSnapshot(tavern);

      // Locators need snapshot v7; their bodies never leave the host.
      expect(wireVersion).toBe(7);
      expect(snapshot.regexes.map(({ regex }) => regex.id)).toEqual([characterRegexId]);
      expect(snapshot.externalRegexes).toEqual([
        { scope, position: 2, id: 'numeric', name: 'Numeric switch', enabled: true },
        { scope, position: 3, id: 'usable', name: 'Usable', enabled: true },
      ]);
      // The unusable item keeps the ID it shares with the character Regex.
      const collection = scope === 'global' ? 'globalRegexes' : 'presetRegexes';
      expect(snapshot.unusableItems).toEqual([
        { scope: collection, position: 1, id: characterRegexId, name: 'Unusable', enabled: true },
        { scope: collection, position: 4, id: null, name: 'Surrogate  ', enabled: true },
      ]);
      // The collection is accounted for item by item.
      expect(snapshot.coverage).toMatchObject({ globalRegexes: true, presetRegexes: true });
      expect(snapshot.diagnostics).toEqual([]);
    },
  );

  it.each(['global', 'preset'] as const)(
    'captures a %s Regex switch the host stores as a number',
    async (scope) => {
      const tavern = createTavern(externalScopeFixture(scope, [
        { id: 'numeric', scriptName: 'Numeric switch', disabled: 1, placement: [1] },
      ]));

      const { snapshot } = await captureSnapshot(tavern);

      expect(snapshot.unusableItems).toEqual([]);
      expect(snapshot.externalRegexes).toEqual([
        { scope, position: 1, id: 'numeric', name: 'Numeric switch', enabled: false },
      ]);
      expect(snapshot.coverage).toMatchObject({ globalRegexes: true, presetRegexes: true });
      expect(snapshot.diagnostics).toEqual([]);
    },
  );

  it('captures execution without global Regex content or an inactive preset allowlist', async () => {
    const tavern = createTavern({ extensionSettings: { regex: 'invalid', preset_allowed_regex: null } });
    expect(await runPromise(tavern.adapter.readEnvironment())).toMatchObject({
      environment: { regexExecution: { extensionEnabled: true, characterAllowed: true, activePreset: null } },
      coverage: { regexExecution: true },
    });
  });

  it('keeps an invalid active preset allowlist unknown', async () => {
    const tavern = createTavern({
      extensionSettings: { preset_allowed_regex: null },
      preset: { apiId: 'test-api', getSelectedPresetName: () => 'Active' },
    });
    expect((await runPromise(tavern.adapter.readEnvironment())).coverage.regexExecution).toBe(false);
  });

  it.each([
    [true, 1],
    [false, null],
    [0, null],
    [1, 1],
    [3, 3],
  ] as const)('reads persisted recursion delay %s as %s without rewriting it', async (
    delayUntilRecursion,
    delayUntil,
  ) => {
    const tavern = createTavern();
    const original = persistedWorldbookEntry({ delayUntilRecursion });
    tavern.state.worldbooks.get('First')!.entries = { 1: original };

    const result = await runPromise(tavern.adapter.createReadScope().readWorldbook('First'));

    expect(result.entries).toMatchObject([{ recursion: { delayUntil } }]);
    expect(JSON.parse(result.rawFingerprint!)).toMatchObject({ entries: { 1: original } });
    expect(tavern.writes).toEqual([]);
  });

  it.each(['chat', 'notes', 'format', 'missing editor', 'empty Regex', 'stale character JSON'])(
    'reads persisted Regex despite unrelated %s state', async (change) => {
      const tavern = createTavern();
      const character = tavern.memory.characters[1];
      const editorData = JSON.parse(character.json_data) as Record<string, unknown>;
      if (change === 'chat') editorData.chat = 'another conversation';
      if (change === 'notes') editorData.creator_notes = 'unsaved note';
      tavern.editor.value = JSON.stringify(editorData, null, change === 'format' ? 2 : undefined);
      if (change === 'missing editor') tavern.editor.remove();
      if (change === 'stale character JSON') character.json_data = '{}';
      if (change === 'empty Regex') {
        tavern.state.regexes = [];
        character.data.extensions.regex_scripts = [];
      }

      const capture = await runPromise(tavern.adapter.createReadScope().captureCharacterRegexes());
      expect(capture.rawRegexes).toEqual(tavern.state.regexes);
      expect(tavern.writes).toEqual([]);
    },
  );

  it('reads legacy display ordering without rewriting persisted entries', async () => {
    const tavern = createTavern();
    const withoutIndex = { ...persistedWorldbookEntry({ uid: 2 }) };
    delete withoutIndex.displayIndex;
    tavern.state.worldbooks.set('First', {
      entries: {
        a: withoutIndex,
        b: persistedWorldbookEntry({ uid: 9, displayIndex: 1 }),
        c: persistedWorldbookEntry({ uid: 3, displayIndex: null }),
      },
      hostOnly: { revision: 1 },
    });
    const result = await runPromise(tavern.adapter.createReadScope().readWorldbook('First'));
    expect(result.entries.map(({ uid }) => uid)).toEqual([9, 2, 3]);
    expect(tavern.state.worldbooks.get('First')!.entries.a).not.toHaveProperty('displayIndex');
    expect(tavern.writes).toEqual([]);
  });

  it.each([
    ['DaoYuan Workshop · renamed', true],
    ['Renamed installation', false],
  ] as const)('discovers a renamed bound installation only within the prefix: %s', async (name, discoverable) => {
    const tavern = createTavern();
    const control = createWorkshopTavernControlEntry('binding', 7, {
      kind: 'character-binding',
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      characterId: 'character.png',
    });
    const rawControl = persistedWorldbookEntry({
      uid: control.uid, comment: control.name, extra: control.extra,
      displayIndex: undefined, disable: true, content: '', probability: 0,
      excludeRecursion: true, preventRecursion: true,
    });
    tavern.state.additional.push(name);
    tavern.memory.additional.push(name);
    tavern.state.worldbooks.set(name, {
      entries: { control: rawControl }, hostOnly: { revision: 1 },
    });
    tavern.state.worldbooks.set('Second', {
      entries: { custom: { uid: 8, comment: 'Unmanaged lore', content: { custom: true } } },
      hostOnly: { revision: 1 },
    });
    const reader = tavern.adapter.createReadScope();
    const scan = await runPromise(reader.scanOwnership());
    expect(scan.ownershipWorldbooks).toEqual(discoverable ? [{
      name,
      controls: [{ kind: 'binding', status: 'valid', entry: expect.objectContaining({ uid: 7 }) }],
    }] : []);
    expect(tavern.count('worldinfo', name)).toBe(discoverable ? 1 : 0);
    expect(tavern.count('worldinfo', 'Second')).toBe(0);
    await expect(runPromise(reader.readWorldbook('Second'))).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
    expect(tavern.writes).toEqual([]);
  });

  it('isolates other characters bindings from the current character', async () => {
    const tavern = createTavern({ charLore: [
      { name: 'someone-else', extraBooks: null },
      { name: 'character', extraBooks: ['First', 'Second'] },
    ] });
    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).resolves.toMatchObject({
      bindings: { primary: 'First', additional: ['First', 'Second'] },
    });
  });

  it('reads current bindings through an unrelated settings archive larger than 16 MiB', async () => {
    const tavern = createTavern({ settings: JSON.stringify({
      extension_settings: { archive: 'x'.repeat(16 * 1024 * 1024) },
      world_info_settings: { world_info: {
        unrelated: { extension: 'preserved by Tavern' },
        charLore: [{ name: 'character', extraBooks: ['First', 'Second'] }],
      } },
    }) });

    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).resolves.toMatchObject({
      bindings: { primary: 'First', additional: ['First', 'Second'] },
    });
    expect(tavern.writes).toEqual([]);
  });

  it('reads current bindings after more than 4096 unrelated character records', async () => {
    const tavern = createTavern({ charLore: [
      ...Array.from({ length: 4_097 }, (_, index) => ({
        name: `other-character-${index}`, extraBooks: null,
      })),
      { name: 'character', extraBooks: ['First', 'Second'] },
    ] });

    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).resolves.toMatchObject({
      bindings: { primary: 'First', additional: ['First', 'Second'] },
    });
    expect(tavern.writes).toEqual([]);
  });

  it('reads up to 1024 current additional bindings without losing their order', async () => {
    const tavern = createTavern();
    const names = Array.from({ length: 1_024 }, (_, index) => `Additional ${index}`);
    tavern.state.additional = names;
    tavern.memory.additional = [...names];
    for (const name of names) {
      tavern.state.worldbooks.set(name, { entries: {}, hostOnly: { revision: 1 } });
    }

    const scan = await runPromise(tavern.adapter.createReadScope().scanOwnership());

    expect(scan.bindings.additional).toEqual(names);
    expect(scan.ownershipWorldbooks).toEqual([]);
    expect(tavern.count('worldinfo')).toBe(0);
    expect(tavern.writes).toEqual([]);
  });

  it.each([
    ['too many current bindings', Array.from({ length: 1_025 }, (_, index) => `Additional ${index}`)],
    ['control character in name', ['Worldbook\u0000']],
  ] as const)('rejects %s without weakening the current target boundary', async (_label, additional) => {
    const tavern = createTavern();
    tavern.state.additional = [...additional];
    tavern.memory.additional = [...additional];

    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings' },
    });
    expect(tavern.writes).toEqual([]);
  });

  it('reads additional bindings as the distinct, non-empty set SillyTavern uses', async () => {
    const tavern = createTavern();
    tavern.state.additional = ['First', '', 'First', 'Second'];
    tavern.memory.additional = ['First', '', 'First', 'Second'];

    const { bindings } = await runPromise(tavern.adapter.createReadScope().scanOwnership());

    expect(bindings.additional).toEqual(['First', 'Second']);
    expect(tavern.writes).toEqual([]);
  });

  it('discovers ownership evidence beyond the old 4096 worldbook inventory limit', async () => {
    const tavern = createTavern();
    for (let index = 0; index < 4_096; index += 1) {
      tavern.state.worldbooks.set(`Unrelated ${index}`, {
        entries: {}, hostOnly: { revision: 1 },
      });
    }
    const control = createWorkshopTavernControlEntry('binding', 7, {
      kind: 'character-binding',
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      characterId: 'character.png',
    });
    tavern.state.worldbooks.set('DaoYuan Workshop · last installation', {
      entries: { control: persistedWorldbookEntry({
        uid: control.uid, comment: control.name, extra: control.extra,
        disable: true, content: '', probability: 0,
        excludeRecursion: true, preventRecursion: true,
      }) },
      hostOnly: { revision: 1 },
    });

    const scan = await runPromise(tavern.adapter.createReadScope().scanOwnership());

    expect(scan.worldbookNames).toEqual([...tavern.state.worldbooks.keys()]);
    expect(scan.ownershipWorldbooks.at(-1)).toMatchObject({
      name: 'DaoYuan Workshop · last installation',
      controls: [{ kind: 'binding', status: 'valid', entry: { uid: 7 } }],
    });
    expect(tavern.writes).toEqual([]);
  });

  it('overlaps at most four ownership reads and retains input order after out-of-order responses', async () => {
    const names = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
      .map((name) => `DaoYuan Workshop · ${name}`);
    const pending = new Map<string, () => void>();
    let announceFirstBatch!: () => void;
    const firstBatch = new Promise<void>((resolve) => { announceFirstBatch = resolve; });
    const completed: string[] = [];
    let active = 0;
    let maximumActive = 0;
    let released = false;
    const tavern = createTavern({ beforeResponse: async (pathname, body) => {
      if (pathname !== '/api/worldinfo/get') return;
      const name = String(body.name);
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      if (!released) await new Promise<void>((resolve) => {
        pending.set(name, resolve);
        if (pending.size === 4) announceFirstBatch();
      });
      active -= 1;
      completed.push(name);
    } });
    tavern.state.additional = names;
    tavern.memory.additional = [...names];
    for (const name of names) {
      tavern.state.worldbooks.set(name, { entries: {}, hostOnly: { revision: 1 } });
    }
    const scan = runPromise(tavern.adapter.createReadScope().scanOwnership());
    try {
      await Promise.race([firstBatch, scan]);
      expect([...pending.keys()]).toEqual(names.slice(0, 4));
    } finally {
      released = true;
      for (const release of [...pending.values()].reverse()) release();
    }

    expect((await scan).ownershipWorldbooks.map(({ name }) => name)).toEqual(names);
    expect(completed.slice(0, 4)).toEqual(names.slice(0, 4).reverse());
    expect(new Set(completed)).toEqual(new Set(names));
    expect(maximumActive).toBe(4);
    expect(tavern.writes).toEqual([]);
  });

  it.each(['request failure', 'malformed outer structure'])(
    'keeps current character reads available when an unrelated book has %s', async (failure) => {
      const tavern = createTavern({ beforeResponse: async (pathname, body) => {
        if (failure === 'request failure'
          && pathname === '/api/worldinfo/get' && body.name === 'Unbound') {
          throw new Error('Persisted worldbook request failed');
        }
      } });
      tavern.state.worldbooks.set('Unbound', {
        entries: failure === 'malformed outer structure' ? null as never : {},
        hostOnly: { revision: 1 },
      });

      const reader = tavern.adapter.createReadScope();
      await expect(runPromise(reader.scanOwnership())).resolves.toMatchObject({
        ownershipWorldbooks: [],
      });
      await expect(runPromise(reader.readWorldbook('First'))).resolves.toMatchObject({
        entries: [expect.objectContaining({ content: 'First content' })],
      });
      await expect(runPromise(reader.captureCharacterRegexes())).resolves.toMatchObject({
        target: { avatar: 'character.png' },
      });
      expect(tavern.count('worldinfo', 'Unbound')).toBe(0);
      expect(tavern.writes).toEqual([]);
    },
  );

  it('allows a persisted host read to finish after the old 20 second deadline', async () => {
    const readMs = 25_000;
    const tavern = createTavern({ beforeResponse: async (pathname) => {
      if (pathname === '/api/worldinfo/get') {
        await new Promise((resolve) => clock.port.setTimeout(() => { resolve(undefined); }, readMs));
      }
    } });
    tavern.state.worldbooks.set('DaoYuan Workshop · slow', { entries: {}, hostOnly: { revision: 1 } });
    const result = Promise.allSettled([runPromise(tavern.adapter.createReadScope().scanOwnership())]);

    await clock.armed(readMs);
    clock.advance(readMs);

    expect(await result).toEqual([{
      status: 'fulfilled', value: expect.objectContaining({
        worldbookNames: ['First', 'Second', 'DaoYuan Workshop · slow'],
      }),
    }]);
    expect(tavern.writes).toEqual([]);
  });

  it('lists worldbooks without decoding unrelated settings JSON', async () => {
    const tavern = createTavern({ settings: 'not valid JSON' });
    const list = tavern.bridge.getWorldbookNames as () => Promise<unknown>;
    await expect(list()).resolves.toEqual(['First', 'Second']);
    await expect(runPromise(tavern.adapter.scanOwnership())).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
  });

  it('reads names and bindings from one damaged settings response, and fails only the bindings', async () => {
    const tavern = createTavern({ settings: 'not valid JSON' });
    const scope = (tavern.bridge.createWorkshopReadScope as () => Readonly<{
      getWorldbookNames(): Promise<unknown>;
      getCharWorldbookNames(character: 'current'): Promise<unknown>;
    }>)();
    await expect(scope.getCharWorldbookNames('current')).rejects.toMatchObject({ reason: 'settings-json-invalid' });
    await expect(scope.getWorldbookNames()).resolves.toEqual(['First', 'Second']);
    expect(tavern.count('settings')).toBe(1);
  });

  it.each([
    [{ name: 'character', extraBooks: null }],
    [{ name: 'character', extraBooks: ['First'] }, { name: 'character', extraBooks: ['Second'] }],
  ])('rejects invalid or duplicate current character bindings: %j', async (...charLore) => {
    const tavern = createTavern({ charLore });
    await expect(runPromise(tavern.adapter.scanOwnership())).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
    expect(tavern.writes).toEqual([]);
  });

  it('shares persisted requests across ownership scan and concurrent content projections', async () => {
    const tavern = createTavern();
    const managedName = 'DaoYuan Workshop · shared';
    tavern.state.worldbooks.set(managedName, { entries: {}, hostOnly: { revision: 1 } });
    // Bound, so discovery keeps its body for the content read.
    tavern.state.additional.push(managedName);
    tavern.memory.additional.push(managedName);
    const reader = tavern.adapter.createReadScope();
    for (const mutation of [
      'replaceWorldbook',
      'mutateCharacterRegexes',
      'rebindCurrentCharacter',
    ]) {
      expect(reader).not.toHaveProperty(mutation);
    }
    const scan = await runPromise(reader.scanOwnership());
    const [first, repeatedFirst, second, regexCapture, managed] = await Promise.all([
      runPromise(reader.readWorldbook('First')),
      runPromise(reader.readWorldbook('First')),
      runPromise(reader.readWorldbook('Second')),
      runPromise(reader.captureCharacterRegexes()),
      runPromise(reader.readWorldbook(managedName)),
    ]);

    expect(scan).toMatchObject({
      characterId: 'character.png',
      bindings: { primary: 'First', additional: ['First', 'Second', managedName] },
      ownershipWorldbooks: [{ name: managedName, controls: [] }],
    });
    expect(managed.entries).toEqual([]);
    expect(tavern.count('worldinfo', managedName)).toBe(1);
    expect(first.entries).toEqual([expect.objectContaining({ content: 'First content' })]);
    expect(repeatedFirst).toEqual(first);
    expect(second.entries).toEqual([expect.objectContaining({ content: 'Second content' })]);
    expect(regexCapture).toMatchObject({
      target: { sessionIndex: 1, avatar: 'character.png' },
      rawRegexes: tavern.state.regexes,
      regexes: [expect.objectContaining({
        scriptName: 'Character rule',
        findRegex: '/foo/g',
      })],
    });
    expect(tavern.count('settings')).toBe(1);
    expect(tavern.count('characters')).toBe(1);
    expect(tavern.count('worldinfo', 'First')).toBe(1);
    expect(tavern.count('worldinfo', 'Second')).toBe(1);
  });

  it('starts each new scope from fresh persisted settings, worldbooks and character data', async () => {
    const tavern = createTavern();
    const managedName = 'DaoYuan Workshop · shared';
    tavern.state.worldbooks.set(managedName, { entries: {}, hostOnly: { revision: 1 } });
    const firstScope = tavern.adapter.createReadScope();
    await runPromise(firstScope.scanOwnership());
    const before = await runPromise(firstScope.readWorldbook('First'));
    await runPromise(firstScope.captureCharacterRegexes());

    tavern.state.worldbooks.set('First', {
      entries: { 1: persistedWorldbookEntry({ content: 'Updated content' }) },
      hostOnly: { revision: 2 },
    });
    tavern.state.worldbooks.delete('Second');
    tavern.state.additional = ['First'];
    tavern.memory.additional = ['First'];
    tavern.state.regexes[0]!.replaceString = 'updated';
    tavern.syncCharacter();
    const nextScope = tavern.adapter.createReadScope();
    const scan = await runPromise(nextScope.scanOwnership());
    const after = await runPromise(nextScope.readWorldbook('First'));
    const regexes = await runPromise(nextScope.captureCharacterRegexes());

    expect(scan.worldbookNames).toEqual(['First', managedName]);
    expect(scan.bindings.additional).toEqual(['First']);
    expect(after.entries[0]).toMatchObject({ content: 'Updated content' });
    expect(after.rawFingerprint).not.toBe(before.rawFingerprint);
    expect(regexes.regexes[0]).toMatchObject({ replaceString: 'updated' });
    expect(tavern.count('settings')).toBe(2);
    expect(tavern.count('characters')).toBe(2);
    expect(tavern.count('worldinfo', 'First')).toBe(2);
    expect(tavern.count('worldinfo', 'Second')).toBe(0);
    expect(tavern.count('worldinfo', managedName)).toBe(2);
  });

  it.each(['settings', 'characters', 'worldinfo'])(
    'does not carry a failed %s request into the next scope', async (endpoint) => {
      const tavern = createTavern();
      tavern.state.failedPath = `/api/${endpoint}/get`;
      const failedScope = tavern.adapter.createReadScope();
      const capture = endpoint === 'characters'
        ? () => runPromise<unknown, unknown>(failedScope.captureCharacterRegexes())
        : () => runPromise<unknown, unknown>(failedScope.readWorldbook('First'));
      await expect(capture()).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
      await expect(capture()).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
      expect(tavern.count(endpoint)).toBe(1);

      tavern.state.failedPath = '';
      const nextScope = tavern.adapter.createReadScope();
      if (endpoint === 'characters') {
        expect((await runPromise(nextScope.captureCharacterRegexes())).rawRegexes)
          .toEqual(tavern.state.regexes);
      } else {
        expect((await runPromise(nextScope.readWorldbook('First'))).entries[0])
          .toMatchObject({ content: 'First content' });
      }
      expect(tavern.count(endpoint)).toBe(2);
    },
  );

  it.each(['open', 'closed'] as const)('keeps legacy mutation reads separate from an %s capture', async (lifetime) => {
    const tavern = createTavern({ legacyWrites: true });
    const reader = tavern.adapter.createReadScope();
    const expected = await runPromise(reader.readWorldbook('First'));
    if (lifetime === 'closed') reader.close();
    const captureRequests = tavern.requests.length;
    // A host-only edit must invalidate the raw fingerprint even though the
    // Workshop content projection is unchanged.
    tavern.state.worldbooks.get('First')!.hostOnly!.revision = 2;

    await expect(runPromise(tavern.adapter.replaceWorldbook('First', expected, expected.entries)))
      .rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(tavern.writes).toEqual([]);
    expect(tavern.count('settings')).toBe(2);
    expect(tavern.count('worldinfo', 'First')).toBe(2);
    const mutationRequests = tavern.requests.slice(captureRequests);
    expect(mutationRequests.every((request) => request.signal !== undefined)).toBe(true);
    const captureSignals = new Set(tavern.requests.slice(0, captureRequests).map(({ signal }) => signal));
    expect(mutationRequests.some(({ signal }) => captureSignals.has(signal))).toBe(false);
  });

  it('rechecks persisted character Regexes before writing after a cached capture', async () => {
    const tavern = createTavern();
    const captured = await runPromise(tavern.adapter.createReadScope().captureCharacterRegexes());
    tavern.state.regexes[0]!.replaceString = 'changed by another client';

    await expect(runPromise(tavern.adapter.mutateCharacterRegexes({
      capture: captured,
      removals: [],
      updates: [{ kind: 'enabled', expected: captured.regexes[0]!, enabled: false }],
      managedOrderIds: [captured.regexes[0]!.id],
    }))).rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(tavern.requests.every(({ pathname }) => pathname.endsWith('/get'))).toBe(true);
    expect(tavern.count('characters')).toBe(2);
  });

  it.each(['avatar', 'regex memory', 'bindings'])(
    'keeps the %s synchronization guard when persisted reads are cached', async (change) => {
      const tavern = createTavern();
      const reader = tavern.adapter.createReadScope();
      await runPromise(reader.scanOwnership());
      await runPromise(reader.captureCharacterRegexes());
      if (change === 'avatar') tavern.memory.characters[1].avatar = 'other.png';
      if (change === 'regex memory') {
        tavern.memory.characters[1].data.extensions.regex_scripts[0]!.replaceString = 'unsaved';
      }
      if (change === 'bindings') tavern.memory.additional = ['Second'];

      await expect(runPromise<unknown, unknown>(change === 'bindings'
        ? reader.scanOwnership()
        : reader.captureCharacterRegexes()))
        .rejects.toBeInstanceOf(WorkshopTavernAdapterError);
      expect(tavern.writes).toEqual([]);
    },
  );

  it('rejects a character switch while concurrent consumers await the persisted character', async () => {
    let releaseResponse!: () => void;
    let announceRequest!: () => void;
    const requestStarted = new Promise<void>((resolve) => {
      announceRequest = resolve;
    });
    const responseReady = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const tavern = createTavern({
      beforeResponse: async (pathname) => {
        if (pathname !== '/api/characters/get') return;
        announceRequest();
        await responseReady;
      },
    });
    const reader = tavern.adapter.createReadScope();
    const outcomes = Promise.allSettled([
      runPromise(reader.scanOwnership()),
      runPromise(reader.captureCharacterRegexes()),
    ]);
    await requestStarted;
    tavern.memory.characters[1].avatar = 'other.png';
    releaseResponse();

    expect(await outcomes).toEqual([
      { status: 'rejected', reason: expect.any(WorkshopTavernAdapterError) },
      { status: 'rejected', reason: expect.any(WorkshopTavernAdapterError) },
    ]);
    expect(tavern.count('characters')).toBe(1);
    expect(tavern.writes).toEqual([]);
  });

  it('supports an old owner bridge without a read-scope capability', async () => {
    const tavern = createTavern();
    const oldBridge = { ...tavern.bridge };
    delete oldBridge.createWorkshopReadScope;
    const oldAdapter = createSillyTavernWorkshopAdapter(oldBridge);
    const reader = oldAdapter.createReadScope();
    expect((await runPromise(reader.scanOwnership())).bindings.additional).toEqual(['First', 'Second']);
    expect((await runPromise(reader.readWorldbook('First'))).entries[0])
      .toMatchObject({ content: 'First content' });
    expect((await runPromise(reader.captureCharacterRegexes())).rawRegexes).toEqual(tavern.state.regexes);
  });

  it('rejects a malformed optional owner capability rather than silently using legacy reads', () => {
    const tavern = createTavern();
    const adapter = createSillyTavernWorkshopAdapter({
      ...tavern.bridge,
      createWorkshopReadScope: () => ({ getWorldbookNames: () => [] }),
    });
    expect(() => adapter.createReadScope()).toThrow();
    expect(tavern.requests).toEqual([]);
  });

  it('scopes each runtime entity read without opening unrelated books', async () => {
    const tavern = createTavern();
    tavern.state.worldbooks.set('Unrelated', {
      entries: null as never, hostOnly: { revision: 1 },
    });
    for (const round of [1, 2]) {
      expect(await runPromise(readWorkshopTavernRuntimeContent(tavern.adapter))).toMatchObject({ entities: [], worldbookNames: ['First'] });
      // Runtime content reads loaded session bindings and names, never full settings or cards.
      expect(tavern.count('settings')).toBe(0);
      expect(tavern.count('characters')).toBe(0);
      expect(tavern.count('worldinfo', 'First')).toBe(round);
      expect(tavern.count('worldinfo', 'Second')).toBe(0);
    }
  });

  it.each([true, false])('captures fresh content with preset API available: %s', async (presetApiAvailable) => {
    if (!presetApiAvailable) vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const tavern = createTavern({
      presetApiAvailable,
      beforeResponse: async (pathname, body) => {
        if (pathname === '/api/worldinfo/get' && body.name === 'Second') {
          throw new Error('Unrelated worldbook request failed');
        }
      },
    });
    tavern.state.worldbooks.get('Second')!.entries = null as never;
    const controller = captureController(tavern, '123e4567-e89b-42d3-a456-426614174000');
    for (const round of [1, 2]) {
      const content = `Captured round ${round}`;
      tavern.state.worldbooks.get('First')!.entries[1] = persistedWorldbookEntry({ content });
      const emitted: WorkshopTavernHostMessage[] = [];
      await controller.handle({
        ...captureFrame, type: 'capture-snapshot',
        actionId: `action_capture_000${round}`,
      }, (event) => { emitted.push(event); });
      const result = emitted.at(-1);
      if (result?.type !== 'snapshot') throw new Error('Expected snapshot');
      const snapshot = decodeWorkshopTavernSnapshotBytes(result.snapshotBytes);
      expect(snapshot.worldbookEntries).toEqual([
        expect.objectContaining({ entry: expect.objectContaining({ content }) }),
      ]);
      expect(snapshot.regexes).toEqual([
        expect.objectContaining({ regex: expect.objectContaining({ scriptName: 'Character rule' }) }),
      ]);
      expect(snapshot.coverage).toEqual({
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: true,
        presetRegexes: presetApiAvailable,
        runtime: false,
        extensions: false,
        regexExecution: presetApiAvailable,
        // This host has no Tavern Helper script collection API.
        characterScripts: false,
        scriptExecution: false,
      });
      expect(snapshot.environment).toEqual({
        runtime: null,
        extensions: [],
        regexExecution: presetApiAvailable
          ? { extensionEnabled: true, characterAllowed: true, activePreset: null }
          : null,
        scriptExecution: null,
      });
      // A preview reads the session's bindings, names and raw Regexes from memory.
      expect(tavern.count('settings')).toBe(0);
      expect(tavern.count('characters')).toBe(0);
      expect(tavern.count('worldinfo', 'First')).toBe(round);
      expect(tavern.count('worldinfo', 'Second')).toBe(0);
    }
  });
});

describe('Workshop Tavern capture read cancellation', () => {
  type ReadScope = Readonly<Record<string, (...args: unknown[]) => Promise<unknown>>> & Readonly<{
    close(): void;
  }>;
  const openScope = (bridge: Readonly<Record<string, unknown>>) => (
    (bridge.createWorkshopReadScope as () => ReadScope)()
  );

  it('cancels an expired read and lets an explicit retry start one bounded replacement', async () => {
    let hold = true;
    const tavern = createTavern({ beforeResponse: async (pathname) => {
      if (pathname === '/api/characters/get' && hold) await never();
    } });
    const expired = runPromise(tavern.adapter.createReadScope().scanOwnership());
    const outcome = expired.catch((error: unknown) => error);
    // The settings read is answered; the character read never is.
    await vi.waitFor(() => expect([tavern.answered('settings'), tavern.count('characters')]).toEqual([1, 1]));
    clock.advance(HOST_READ_TIMEOUT_MS);

    expect(await outcome).toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
    });
    // Only the expired bindings consumer needed the character response.
    expect(tavern.signals('characters').map((signal) => signal?.aborted)).toEqual([true]);
    expect(tavern.signals('settings').map((signal) => signal?.aborted)).toEqual([false]);

    hold = false;
    const retry = tavern.adapter.createReadScope();
    await expect(runPromise(retry.scanOwnership())).resolves.toMatchObject({
      bindings: { primary: 'First', additional: ['First', 'Second'] },
    });
    retry.close();
    expect(tavern.signals('characters').map((signal) => signal?.aborted)).toEqual([true, false]);
    expect(tavern.count('settings')).toBe(2);
    expect(tavern.writes).toEqual([]);
  });

  it('keeps a shared request while another consumer of the same scope still waits', async () => {
    let releaseSettings!: () => void;
    const settingsReady = new Promise<void>((resolve) => { releaseSettings = resolve; });
    const tavern = createTavern({ beforeResponse: async (pathname) => {
      if (pathname === '/api/characters/get') await never();
      if (pathname === '/api/settings/get') await settingsReady;
    } });
    const scope = openScope(tavern.bridge);
    const bindingsWait = new AbortController();
    const namesWait = new AbortController();
    const bindings = scope.getCharWorldbookNames!('current', { signal: bindingsWait.signal });
    const names = scope.getWorldbookNames!({ signal: namesWait.signal });
    const repeatedNames = scope.getWorldbookNames!();
    await vi.waitFor(() => expect(tavern.count('characters')).toBe(1));

    bindingsWait.abort(new Error('bindings wait expired'));
    await expect(bindings).rejects.toThrow('bindings wait expired');
    expect(tavern.signals('characters')[0]?.aborted).toBe(true);
    expect(tavern.signals('settings')[0]?.aborted).toBe(false);

    namesWait.abort(new Error('names wait expired'));
    await expect(names).rejects.toThrow('names wait expired');
    // A historical consumer without a signal keeps the request until it settles.
    expect(tavern.signals('settings')[0]?.aborted).toBe(false);
    releaseSettings();
    await expect(repeatedNames).resolves.toEqual(['First', 'Second']);
    expect(tavern.count('settings')).toBe(1);
  });

  it('aborts a request when its last waiting consumer leaves', async () => {
    const tavern = createTavern({ beforeResponse: async (pathname) => {
      if (pathname === '/api/settings/get') await never();
    } });
    const scope = openScope(tavern.bridge);
    const waits = [new AbortController(), new AbortController()];
    const reads = waits.map(({ signal }) => scope.getWorldbookNames!({ signal }));
    await vi.waitFor(() => expect(tavern.count('settings')).toBe(1));
    waits[0]!.abort(new Error('first'));
    expect(tavern.signals('settings')[0]?.aborted).toBe(false);
    waits[1]!.abort(new Error('second'));
    await expect(Promise.allSettled(reads)).resolves.toEqual([
      { status: 'rejected', reason: expect.objectContaining({ message: 'first' }) },
      { status: 'rejected', reason: expect.objectContaining({ message: 'second' }) },
    ]);
    expect(tavern.signals('settings')[0]?.aborted).toBe(true);

    // A later consumer of the same scope gets its own request, not the abandoned one.
    const later = scope.getWorldbookNames!({ signal: new AbortController().signal });
    await vi.waitFor(() => expect(tavern.count('settings')).toBe(2));
    scope.close();
    await expect(later).rejects.toBeInstanceOf(Error);
    expect(tavern.signals('settings').map((signal) => signal?.aborted)).toEqual([true, true]);
    await expect(scope.getWorldbookNames!()).rejects.toThrow('Workshop read scope is closed');
  });

  it('aborts a cancelled capture without waiting for its deadline', async () => {
    const tavern = createTavern({ beforeResponse: async (pathname, body) => {
      if (pathname === '/api/worldinfo/get' && body.name === 'First') await never();
    } });
    const controller = captureController(tavern, '123e4567-e89b-42d3-a456-426614174000');
    const emitted: WorkshopTavernHostMessage[] = [];
    const capture = controller.handle({ ...captureFrame, type: 'capture-snapshot', actionId: 'action_capture_0001' },
      (event) => { emitted.push(event); });
    await vi.waitFor(() => expect(tavern.count('worldinfo', 'First')).toBe(1));
    await controller.handle({ ...captureFrame, type: 'cancel', actionId: 'action_cancel_0001' },
      (event) => { emitted.push(event); });
    await capture;

    expect(tavern.signals('worldinfo').every((signal) => signal?.aborted)).toBe(true);
    expect(emitted.map((event) => [event.type, event.actionId])).toEqual([
      ['failure', 'action_cancel_0001'],
      ['failure', 'action_capture_0001'],
    ]);
    expect(emitted).toMatchObject([{ code: 'cancelled' }, { code: 'cancelled' }]);
    expect(tavern.writes).toEqual([]);
  });

  it('supports a released read scope that ignores signals and cannot close', async () => {
    const tavern = createTavern();
    const adapter = createSillyTavernWorkshopAdapter({
      ...tavern.bridge,
      createWorkshopReadScope: () => {
        const scope = openScope(tavern.bridge);
        return Object.fromEntries(Object.entries(scope)
          .filter(([name]) => name !== 'close')
          .map(([name, read]) => [name, (first?: unknown) => read(first)]));
      },
    });
    const reader = adapter.createReadScope();
    expect((await runPromise(reader.scanOwnership())).bindings.additional).toEqual(['First', 'Second']);
    expect((await runPromise(reader.readWorldbook('First'))).entries[0]).toMatchObject({ content: 'First content' });
    reader.close();
    // Without consumer signals or close, owned requests run to completion.
    expect(tavern.requests.some((request) => request.signal?.aborted)).toBe(false);
  });

});

describe('Workshop Tavern session reads', () => {
  const sessionScope = (tavern: ReturnType<typeof createTavern>) => (
    tavern.adapter.createReadScope({ freshness: 'session' })
  );

  it('answers bindings, names and character Regex without settings or character requests', async () => {
    const tavern = createTavern();
    const session = sessionScope(tavern);
    const scan = await runPromise(session.scanOwnership());
    const regexes = await runPromise(session.captureCharacterRegexes());
    session.close();
    expect(scan).toMatchObject({
      characterId: 'character.png',
      bindings: { primary: 'First', additional: ['First', 'Second'] },
      worldbookNames: ['First', 'Second'],
    });
    expect(regexes).toMatchObject({ target: { sessionIndex: 1, avatar: 'character.png' }, rawRegexes: tavern.state.regexes });
    expect(tavern.requests).toEqual([]);

    const durable = tavern.adapter.createReadScope();
    expect(await runPromise(durable.scanOwnership())).toEqual(scan);
    expect(await runPromise(durable.captureCharacterRegexes())).toEqual(regexes);
    durable.close();
    expect(tavern.count('settings')).toBe(1);
    expect(tavern.count('characters')).toBe(1);
  });

  it('keeps every raw character Regex field and snapshots the shared memory array', async () => {
    const tavern = createTavern();
    const raw = tavern.memory.characters[1].data.extensions.regex_scripts as Record<string, unknown>[];
    Object.assign(raw[0]!, { substituteRegex: 2, placement: [1, 2], futureField: { kept: true } });
    const capture = await runPromise(sessionScope(tavern).captureCharacterRegexes());
    raw[0]!.replaceString = 'edited after capture';

    expect(capture.rawRegexes).toEqual([expect.objectContaining({
      substituteRegex: 2, placement: [1, 2], futureField: { kept: true }, replaceString: 'bar',
    })]);
    expect(tavern.requests).toEqual([]);
  });

  it('reads a not yet fully loaded character from persistence', async () => {
    const tavern = createTavern();
    Object.assign(tavern.memory.characters[1], { shallow: true });
    const session = sessionScope(tavern);
    await runPromise(session.scanOwnership());
    await runPromise(session.captureCharacterRegexes());
    expect(tavern.count('characters')).toBe(1);
    expect(tavern.count('settings')).toBe(1);
  });

  it('leaves memory and persistence disagreement to durable scopes', async () => {
    const tavern = createTavern({ charLore: [{ name: 'character', extraBooks: [] }] });
    tavern.memory.characters[1].data.extensions.regex_scripts[0]!.replaceString = 'unsaved';
    await expect(runPromise(sessionScope(tavern).scanOwnership())).resolves.toMatchObject({
      bindings: { additional: ['First', 'Second'] },
    });
    await expect(runPromise(sessionScope(tavern).captureCharacterRegexes())).resolves.toMatchObject({
      rawRegexes: [expect.objectContaining({ replaceString: 'unsaved' })],
    });

    // Apply preflight and final readback use durable scopes, which still reject both.
    await expect(runPromise(tavern.adapter.createReadScope().scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'character-bindings-unsynchronized' },
    });
    await expect(runPromise(tavern.adapter.createReadScope().captureCharacterRegexes()))
      .rejects.toBeInstanceOf(WorkshopTavernAdapterError);
    expect(tavern.writes).toEqual([]);
  });

  it('rejects a session read when no current character is loaded', async () => {
    const tavern = createTavern();
    tavern.memory.characterId = 2;
    await expect(runPromise(sessionScope(tavern).scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'character-unavailable' },
    });
    expect(tavern.requests).toEqual([]);
  });

  it('keeps the name list its discovery saw for later existence checks', async () => {
    const tavern = createTavern();
    const session = sessionScope(tavern);
    expect((await runPromise(session.scanOwnership())).worldbookNames).toEqual(['First', 'Second']);
    // A book deleted or created after discovery does not change this scope's view.
    tavern.memory.worldbookNames = ['Second', 'Created later'];
    await expect(runPromise(session.readWorldbook('First'))).resolves.toMatchObject({ name: 'First' });
    await expect(runPromise(session.readWorldbook('Created later'))).rejects.toBeInstanceOf(WorkshopTavernAdapterError);
    session.close();
    expect(tavern.count('settings')).toBe(0);
    expect(tavern.count('worldinfo', 'Created later')).toBe(0);
  });

  it('lists names from settings when the loaded name getter is unavailable', async () => {
    const tavern = createTavern({ sessionNamesAvailable: false });
    const scan = await runPromise(sessionScope(tavern).scanOwnership());
    expect(scan.worldbookNames).toEqual(['First', 'Second']);
    expect(tavern.count('settings')).toBe(1);
    expect(tavern.count('characters')).toBe(0);
  });

  it('names the owned request a timed-out read was still waiting for', async () => {
    const tavern = createTavern({ beforeResponse: async (pathname) => {
      if (pathname === '/api/characters/get') await never();
    } });
    const outcome = runPromise(tavern.adapter.createReadScope().scanOwnership()).catch((error: unknown) => error);
    await vi.waitFor(() => expect([tavern.answered('settings'), tavern.count('characters')]).toEqual([1, 1]));
    clock.advance(HOST_READ_TIMEOUT_MS);
    const error = await outcome as { cause?: Record<string, unknown> };
    expect(error.cause).toMatchObject({
      reason: 'host-operation-timeout',
      hostOperation: 'getCharWorldbookNames',
      reads: {
        requests: [
          { endpoint: 'character', phase: 'awaiting-response', elapsedMs: 30_000 },
          { endpoint: 'settings', phase: 'settled', responseMs: 0 },
        ],
        omittedCount: 0,
      },
    });
    expect(JSON.stringify(error.cause?.reads)).not.toMatch(/First|character\.png|charLore/u);
  });

  it('shows how much of a Worldbook download arrived when it stalls before the end', async () => {
    let download: ReturnType<typeof streamedBody> | undefined;
    const tavern = createTavern({
      // The headers take a second; the body then stalls after 150 bytes.
      beforeResponse: async (pathname) => {
        if (pathname === '/api/worldinfo/get') {
          await new Promise((resolve) => clock.port.setTimeout(() => { resolve(undefined); }, 1_000));
        }
      },
      respond: (pathname, text, signal) => {
        if (pathname !== '/api/worldinfo/get') return undefined;
        download = streamedBody(text, signal);
        return download.response;
      },
    });
    const outcome = runPromise(tavern.adapter.createReadScope().readWorldbook('First')).catch((error: unknown) => error);
    await clock.armed(1_000);
    clock.advance(1_000);
    await vi.waitFor(() => { expect(download).toBeDefined(); });
    await download!.readerWaiting();
    download!.deliver(100);
    await download!.readerWaiting();
    clock.advance(4_000);
    download!.deliver(50);
    await download!.readerWaiting();
    clock.advance(25_000);
    const error = await outcome as { cause?: Record<string, unknown> };
    expect(error.cause).toMatchObject({
      reason: 'host-operation-timeout',
      hostOperation: 'readWorkshopWorldbookSnapshot',
      elapsedMs: 30_000,
      timerLagMs: 0,
      reads: {
        requests: expect.arrayContaining([{
          endpoint: 'worldbook',
          phase: 'downloading-body',
          elapsedMs: 30_000,
          responseMs: 1_000,
          declaredBytes: expect.any(Number),
          encoding: 'gzip',
          serverMs: 812,
          receivedBytes: 150,
          lastChunkMs: 5_000,
        }]),
      },
    });
    const [stalled] = (error.cause?.reads as { requests: { declaredBytes: number }[] }).requests;
    expect(stalled!.declaredBytes).toBeGreaterThan(150);
    expect(JSON.stringify(error.cause?.reads)).not.toMatch(/First content/u);
  });

  it('shows a complete download with a slow parse apart from a stalled one', async () => {
    const parse = JSON.parse.bind(JSON);
    const parseSpy = vi.spyOn(JSON, 'parse').mockImplementation((text, reviver) => {
      // Parsing is synchronous main-thread work: it moves the clock without a timer firing.
      if (typeof text === 'string' && text.includes('"world_names"')) clock.advance(9_000);
      return parse(text, reviver);
    });
    try {
      const tavern = createTavern({
        beforeResponse: async (pathname) => {
          if (pathname === '/api/characters/get') await never();
        },
        respond: (pathname, text, signal) => {
          if (pathname !== '/api/settings/get') return undefined;
          const download = streamedBody(text, signal);
          download.deliver();
          return download.response;
        },
      });
      const outcome = runPromise(tavern.adapter.createReadScope().scanOwnership()).catch((error: unknown) => error);
      await vi.waitFor(() => {
        expect(tavern.readScopes[0]?.describeWorkshopReads().requests)
          .toContainEqual(expect.objectContaining({ endpoint: 'settings', phase: 'settled' }));
      });
      clock.advance(30_000);
      const error = await outcome as { cause?: Record<string, unknown> };
      expect(error.cause).toMatchObject({
        hostOperation: 'getCharWorldbookNames',
        reads: {
          requests: [
            { endpoint: 'character', phase: 'awaiting-response' },
            {
              endpoint: 'settings',
              phase: 'settled',
              downloadedMs: 0,
              parsedMs: 9_000,
              receivedBytes: expect.any(Number),
            },
          ],
        },
      });
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('names the owned request phase of a read that fails before its deadline', async () => {
    const tavern = createTavern();
    tavern.state.failedPath = '/api/characters/get';
    const error = await runPromise(tavern.adapter.createReadScope().scanOwnership())
      .catch((caught: unknown) => caught) as { cause?: Record<string, unknown> };
    let failed: Record<string, unknown> | undefined = error.cause;
    while (failed !== undefined && !Object.hasOwn(failed, 'hostOperation')) {
      failed = failed.cause as Record<string, unknown> | undefined;
    }
    expect(failed).toMatchObject({
      hostOperation: 'getCharWorldbookNames',
      hostPhase: 'settled-with-error',
      reads: {
        requests: expect.arrayContaining([
          expect.objectContaining({ endpoint: 'character', phase: 'failed' }),
        ]),
        omittedCount: 0,
      },
    });
  });
});

describe('Workshop Tavern ownership discovery from the host cache', () => {
  const sha256 = 'a'.repeat(64);
  const currentInstallation = '123e4567-e89b-42d3-a456-426614174000';
  const otherInstallation = '123e4567-e89b-42d3-a456-426614174001';
  const rawControl = (control: ReturnType<typeof createWorkshopTavernControlEntry>) => persistedWorldbookEntry({
    uid: control.uid, comment: control.name, extra: control.extra,
    disable: true, content: '', probability: 0, excludeRecursion: true, preventRecursion: true,
  });
  const installationBook = (
    installationId: string,
    characterId: string,
    extraEntries: Record<string, Readonly<Record<string, unknown>>> = {},
  ) => ({
    entries: {
      binding: rawControl(createWorkshopTavernControlEntry('binding', 1, {
        kind: 'character-binding', installationId, characterId,
      })),
      ledger: rawControl(createWorkshopTavernControlEntry('ledger', 2, {
        kind: 'installation-ledger', installationId, revision: 1,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: sha256 },
        planHash: sha256, packages: [], replacements: [],
      })),
      ...extraEntries,
    },
    hostOnly: { revision: 1 },
  });
  const addBook = (
    tavern: ReturnType<typeof createTavern>,
    name: string,
    persisted: ReturnType<typeof installationBook>,
    cached: ReturnType<typeof installationBook> | null = persisted,
  ) => {
    tavern.state.worldbooks.set(name, persisted);
    if (cached !== null) tavern.hostCache.set(name, structuredClone(cached));
  };
  const scan = async (tavern: ReturnType<typeof createTavern>, freshness: 'session' | 'durable') => {
    const reader = tavern.adapter.createReadScope({ freshness });
    try {
      return await runPromise(reader.scanOwnership());
    } finally {
      reader.close();
    }
  };
  const otherName = workshopTavernWorldbookName(otherInstallation);
  const currentName = workshopTavernWorldbookName(currentInstallation);

  it('reads unrelated large candidates from the warm host cache, and persistence when durable', async () => {
    const tavern = createTavern();
    const lore = Object.fromEntries(Array.from({ length: 2_000 }, (_, index) => [
      `lore-${index}`, persistedWorldbookEntry({ uid: 10 + index, content: 'x'.repeat(1_000) }),
    ]));
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png', lore));

    const session = await scan(tavern, 'session');
    expect(session.ownershipWorldbooks).toEqual([{
      name: otherName,
      controls: [
        expect.objectContaining({ kind: 'binding', status: 'valid' }),
        expect.objectContaining({ kind: 'ledger', status: 'valid' }),
      ],
    }]);
    expect(inspectManagedWorldbook(session)).toMatchObject({ managed: null, diagnostics: [], ownershipBlocked: false });
    expect(tavern.count('worldinfo', otherName)).toBe(0);

    expect(await scan(tavern, 'durable')).toEqual(session);
    expect(tavern.count('worldinfo', otherName)).toBe(1);
  });

  it('reads each large candidate once in a durable scope, whichever consumers need its body', async () => {
    const tavern = createTavern();
    const lore = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [
      `lore-${index}`, persistedWorldbookEntry({ uid: 10 + index, content: 'x'.repeat(1_000) }),
    ]));
    // Six candidates, so discovery spans two bounded batches: the current
    // installation, bound to this character, and five other characters' books.
    addBook(tavern, currentName, installationBook(currentInstallation, 'character.png', lore));
    tavern.state.additional.push(currentName);
    tavern.memory.additional.push(currentName);
    const others = Array.from({ length: 5 }, (_, index) => workshopTavernWorldbookName(
      `123e4567-e89b-42d3-a456-42661417500${index}`,
    ));
    others.forEach((name, index) => addBook(
      tavern, name, installationBook(`123e4567-e89b-42d3-a456-42661417500${index}`, `other-${index}.png`, lore),
    ));

    const reader = tavern.adapter.createReadScope();
    const discovered = await runPromise(reader.scanOwnership());
    const [managed, repeated] = await Promise.all([
      runPromise(reader.readWorldbook(currentName)),
      runPromise(reader.readWorldbook(currentName)),
    ]);
    reader.close();

    expect(inspectManagedWorldbook(discovered)).toMatchObject({
      managed: { name: currentName, bound: true },
      diagnostics: [],
      ownershipBlocked: false,
    });
    // Discovery keeps only control entries; the content read of the same book shares its request.
    expect(discovered.ownershipWorldbooks.every(({ controls }) => controls.length === 2)).toBe(true);
    expect(managed.entries).toHaveLength(302);
    expect(repeated).toEqual(managed);
    for (const name of [currentName, ...others]) expect(tavern.count('worldinfo', name)).toBe(1);
    expect(tavern.count('worldinfo')).toBe(6);
    expect(tavern.count('settings')).toBe(1);
    expect(tavern.count('characters')).toBe(1);
  });

  it('fills a cold host cache once and reuses it for later session scopes', async () => {
    const tavern = createTavern();
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'), null);
    await scan(tavern, 'session');
    await scan(tavern, 'session');
    expect(tavern.count('worldinfo', otherName)).toBe(1);
    // SillyTavern owns that request: it is not one Workshop can abort.
    expect(tavern.signals('worldinfo')).toEqual([undefined]);
  });

  it('confirms an unbound interrupted installation from persistence before recovering it', async () => {
    const tavern = createTavern();
    addBook(tavern, currentName, installationBook(currentInstallation, 'character.png'));
    const session = await scan(tavern, 'session');
    expect(tavern.signals('worldinfo').map((signal) => signal !== undefined)).toEqual([true]);
    expect(inspectManagedWorldbook(session)).toMatchObject({
      managed: { name: currentName, bound: false },
      diagnostics: [{ code: 'orphan-binding-marker' }],
      ownershipBlocked: false,
    });
  });

  it('rejects conflicting owners found through the host cache', async () => {
    const tavern = createTavern();
    addBook(tavern, currentName, installationBook(currentInstallation, 'character.png'));
    tavern.state.additional.push(currentName);
    tavern.memory.additional.push(currentName);
    addBook(tavern, otherName, installationBook(otherInstallation, 'character.png'));

    expect(inspectManagedWorldbook(await scan(tavern, 'session'))).toMatchObject({
      managed: null,
      diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'ownership-ambiguous' })]),
      ownershipBlocked: true,
    });
    expect(tavern.count('worldinfo', currentName)).toBe(1);
    expect(tavern.count('worldinfo', otherName)).toBe(1);
  });

  it('does not let a stale host cache stand in for durable ownership evidence', async () => {
    const tavern = createTavern();
    // Another tab or device finished part of an install after this page cached the book.
    addBook(
      tavern, currentName,
      installationBook(currentInstallation, 'character.png'),
      installationBook(currentInstallation, 'other.png'),
    );
    expect(inspectManagedWorldbook(await scan(tavern, 'session'))).toMatchObject({ managed: null, diagnostics: [] });
    expect(tavern.count('worldinfo', currentName)).toBe(0);

    // Apply preflight and final readback are durable and see the interrupted install.
    expect(inspectManagedWorldbook(await scan(tavern, 'durable'))).toMatchObject({
      managed: { name: currentName, bound: false },
      diagnostics: [{ code: 'orphan-binding-marker' }],
    });

    // A stale cached claim is checked against persistence rather than trusted.
    addBook(
      tavern, otherName,
      installationBook(otherInstallation, 'other.png'),
      installationBook(otherInstallation, 'character.png'),
    );
    const session = await scan(tavern, 'session');
    expect(tavern.count('worldinfo', otherName)).toBe(1);
    expect(session.ownershipWorldbooks.find(({ name }) => name === otherName)?.controls)
      .toEqual((await scan(tavern, 'durable')).ownershipWorldbooks.find(({ name }) => name === otherName)?.controls);
  });

  it('shares a pending non-abortable candidate across runner bridges without granting ownership', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const tavern = createTavern({ beforeResponse: async (_path, body) => { if (body.name === otherName) await pending; } });
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'), null);
    const first = tavern.adapter.createReadScope({ freshness: 'session' });
    // Two separate Helper windows in the same Tavern page.
    const secondFrame = Object.assign(Object.create(tavern.source) as Window, { parent: tavern.source });
    const secondRunner = recordReadScopes(createWorkshopTavernOwnerBridge(secondFrame));
    const second = createSillyTavernWorkshopAdapter(secondRunner.bridge).createReadScope({ freshness: 'session' });
    const abandoned = runPromise(first.scanOwnership()).catch((error: unknown) => error);
    await vi.waitFor(() => expect(tavern.count('worldinfo', otherName)).toBe(1));
    first.close();
    const current = runPromise(second.scanOwnership());
    // The second scope's candidate read joins the pending load.
    await vi.waitFor(() => expect(secondRunner.scopes.at(-1)?.describeWorkshopReads().requests).toHaveLength(1));
    finish();
    expect(inspectManagedWorldbook(await current)).toMatchObject({ managed: null, ownershipBlocked: false });
    await abandoned;
    expect(tavern.count('worldinfo', otherName)).toBe(1);
    second.close();
  });

  it('rereads changed bindings in the same chat and fences a superseded book response', async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const tavern = createTavern({ beforeResponse: async (_path, body) => { if (body.name === 'Second') await pending; } });
    let primary: string | null = 'First';
    let additional: string[] = [];
    Object.assign(tavern.source, { getCharWorldbookNames: () => ({ primary, additional }) });
    Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, tavern.bridge);
    const runtime = installWorkshopTavernHost({ channel: 'preview', releaseId: 'bindings', workshopOrigin: location.origin });
    const notified = vi.fn();
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, notified);
    try {
      expect((await runtime.api.getEntry()).data.entries).toEqual([]);
      await tavern.emit('settings_updated');
      await runtime.api.getEntry();
      expect(tavern.count('worldinfo', 'First')).toBe(1);
      primary = 'Second';
      await tavern.emit('character_edited');
      const reading = runtime.api.getEntry();
      await vi.waitFor(() => expect(tavern.count('worldinfo', 'Second')).toBe(1));
      primary = null;
      await tavern.emit('settings_updated');
      expect((await reading).data.entries).toEqual([]);
      expect(tavern.signals('worldinfo').at(-1)?.aborted).toBe(true);
      finish();
      // An auxiliary binding alone invalidates the empty snapshot. A dangling
      // managed installation must keep the public read failure semantics.
      notified.mockClear();
      const failure = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      additional = [currentName];
      await tavern.emit('settings_updated');
      await expect(runtime.api.getEntry()).rejects.toMatchObject({ code: 'WORKSHOP_ENTRIES_READ_FAILED' });
      expect(failure).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ diagnostic: expect.objectContaining({ reason: 'worldbook-binding-missing' }) }));
      failure.mockRestore();
      expect(notified).toHaveBeenCalled();
      additional = [];
      await tavern.emit('character_edited');
      expect((await runtime.api.getEntry()).data.entries).toEqual([]);
    } finally {
      finish();
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, notified);
      runtime.uninstall();
    }
  });

  it('joins an in-flight host load from an explicit retry instead of starting another', async () => {
    let releaseLoad!: () => void;
    const loadReady = new Promise<void>((resolve) => { releaseLoad = resolve; });
    const tavern = createTavern({ beforeResponse: async (pathname, body) => {
      if (pathname === '/api/worldinfo/get' && body.name === otherName) await loadReady;
    } });
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'), null);
    const expired = scan(tavern, 'session').catch((error: unknown) => error);
    await vi.waitFor(() => expect(tavern.count('worldinfo', otherName)).toBe(1));
    clock.advance(HOST_READ_TIMEOUT_MS);
    expect(await expired).toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'host-operation-timeout' },
    });

    const retry = scan(tavern, 'session');
    // The retry's candidate read joins the pending load.
    await vi.waitFor(() => {
      expect(tavern.readScopes).toHaveLength(2);
      expect(tavern.readScopes[1]!.describeWorkshopReads().requests).toHaveLength(1);
    });
    releaseLoad();
    await expect(retry).resolves.toMatchObject({ ownershipWorldbooks: [{ name: otherName }] });
    expect(tavern.count('worldinfo', otherName)).toBe(1);
  });

  it('names a stalled host-cache load in the timeout timing', async () => {
    const tavern = createTavern({ beforeResponse: async (pathname, body) => {
      if (pathname === '/api/worldinfo/get' && body.name === otherName) await never();
    } });
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'), null);
    const expired = scan(tavern, 'session').catch((error: unknown) => error);
    await vi.waitFor(() => expect(tavern.count('worldinfo', otherName)).toBe(1));
    clock.advance(HOST_READ_TIMEOUT_MS);
    const error = await expired as { cause?: Record<string, unknown> };
    expect(error.cause).toMatchObject({
      reason: 'host-operation-timeout',
      reads: {
        requests: expect.arrayContaining([
          expect.objectContaining({ endpoint: 'worldbook', phase: 'awaiting-response', elapsedMs: 30_000 }),
        ]),
      },
    });
    expect(JSON.stringify(error.cause?.reads)).not.toContain(otherName);
  });

  it('reads candidates from persistence when the host cache API is unavailable', async () => {
    const tavern = createTavern({ hostCacheAvailable: false });
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'));
    await scan(tavern, 'session');
    await scan(tavern, 'session');
    expect(tavern.count('worldinfo', otherName)).toBe(2);
  });

  it('keeps bound books and possible claimants after discovery and releases unrelated bodies', async () => {
    const tavern = createTavern();
    const claimantInstallation = '123e4567-e89b-42d3-a456-426614174002';
    const claimantName = workshopTavernWorldbookName(claimantInstallation);
    addBook(tavern, currentName, installationBook(currentInstallation, 'character.png'));
    tavern.state.additional.push(currentName);
    tavern.memory.additional.push(currentName);
    // An unbound book whose Binding names this card, and one naming another.
    addBook(tavern, claimantName, installationBook(claimantInstallation, 'character.png'));
    addBook(tavern, otherName, installationBook(otherInstallation, 'other.png'));

    const reader = tavern.adapter.createReadScope();
    const discovered = await runPromise(reader.scanOwnership());
    expect(discovered.ownershipWorldbooks.map(({ name }) => name).sort())
      .toEqual([currentName, claimantName, otherName].sort());
    for (const name of [currentName, claimantName, otherName]) {
      await runPromise(reader.readWorldbook(name, { skipUnusableEntries: true }));
    }
    reader.close();

    expect(tavern.count('worldinfo', currentName)).toBe(1);
    expect(tavern.count('worldinfo', claimantName)).toBe(1);
    // Only the unrelated book is downloaded again by a later reader.
    expect(tavern.count('worldinfo', otherName)).toBe(2);
  });
});

describe('Workshop Tavern Worldbook snapshot shapes', () => {
  type SnapshotScope = Readonly<{
    readWorkshopWorldbookSnapshot(name: string, options?: unknown): Promise<{ raw: unknown; entries: unknown[] }>;
    releaseWorkshopWorldbook(name: string): void;
  }>;
  const openScope = (tavern: ReturnType<typeof createTavern>) => (
    (tavern.bridge.createWorkshopReadScope as () => SnapshotScope)()
  );

  it('lends current readers the scope raw and projects entries only when asked', async () => {
    const tavern = createTavern();
    const scope = openScope(tavern);
    const legacy = await scope.readWorkshopWorldbookSnapshot('First');
    const lent = await scope.readWorkshopWorldbookSnapshot('First', { shape: 'entries' });
    const fingerprint = await scope.readWorkshopWorldbookSnapshot('First', { shape: 'fingerprint' });

    expect(tavern.count('worldinfo', 'First')).toBe(1);
    // A historical caller still gets a detached copy; current shapes share one parse.
    expect(legacy.raw).not.toBe(lent.raw);
    expect(fingerprint.raw).toBe(lent.raw);
    expect(lent.raw).toEqual(tavern.state.worldbooks.get('First'));
    expect(legacy.raw).toEqual(lent.raw);
    expect(lent.entries).toEqual(legacy.entries);
    expect(fingerprint.entries).toEqual([]);
  });

  it('reads the same fingerprint without projecting entries', async () => {
    const tavern = createTavern();
    const reader = tavern.adapter.createReadScope();
    const full = await runPromise(reader.readWorldbook('First', { skipUnusableEntries: false }));
    const fingerprint = await runPromise(reader.readWorldbook('First', { fingerprintOnly: true }));
    reader.close();
    expect(fingerprint).toEqual({ name: 'First', entries: [], rawFingerprint: full.rawFingerprint, unusableItems: [] });
    expect(full.entries).toHaveLength(1);
  });

  it.each(['entries', 'fingerprint', undefined])('refuses a book without an entry record (shape %s)', async (shape) => {
    const tavern = createTavern();
    tavern.state.worldbooks.set('First', { entries: [] as unknown as FixtureWorldbook['entries'] });
    await expect(openScope(tavern).readWorkshopWorldbookSnapshot('First', { shape }))
      .rejects.toMatchObject({ reason: 'worldbook-response-invalid' });
  });

  it('releases only a settled body, never a pending or failed read', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const tavern = createTavern({ beforeResponse: async (pathname, body) => {
      if (pathname === '/api/worldinfo/get' && body.name === 'First') await held;
    } });
    const scope = openScope(tavern);
    const pending = scope.readWorkshopWorldbookSnapshot('First', { shape: 'entries' });
    await vi.waitFor(() => expect(tavern.count('worldinfo', 'First')).toBe(1));
    scope.releaseWorkshopWorldbook('First');
    const joined = scope.readWorkshopWorldbookSnapshot('First', { shape: 'entries' });
    release();
    expect((await joined).raw).toBe((await pending).raw);
    expect(tavern.count('worldinfo', 'First')).toBe(1);

    scope.releaseWorkshopWorldbook('First');
    await scope.readWorkshopWorldbookSnapshot('First', { shape: 'entries' });
    expect(tavern.count('worldinfo', 'First')).toBe(2);

    tavern.state.failedPath = '/api/worldinfo/get';
    await expect(scope.readWorkshopWorldbookSnapshot('Second', { shape: 'entries' })).rejects.toBeDefined();
    scope.releaseWorkshopWorldbook('Second');
    await expect(scope.readWorkshopWorldbookSnapshot('Second', { shape: 'entries' })).rejects.toBeDefined();
    expect(tavern.count('worldinfo', 'Second')).toBe(1);
  });
});
