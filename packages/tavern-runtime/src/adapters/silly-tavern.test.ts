// @vitest-environment node

import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';

import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY,
  WORKSHOP_TAVERN_EXTRA_KEY,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  workshopTavernCharacterBindingCodec,
} from '../domain';
import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  createSillyTavernWorkshopAdapter,
} from './silly-tavern';
import { runPromise } from '@daoyuan/effect-kit/run';
import { failureEvidence } from '../controller/failure-diagnostic';
import { readHostFailureEvidence } from '../host-operations/report';

function rawWorldbookEntry(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    uid: 0,
    name: 'Legacy lore',
    enabled: true,
    strategy: {
      type: 'selective',
      keys: [],
      keys_secondary: {
        keys: [],
        // Legal historical data can omit `logic`.
      },
      scan_depth: 'same_as_global',
    },
    position: {
      type: 'before_character_definition',
      role: 'system',
      depth: 4,
      order: 100,
    },
    content: 'private legacy body',
    probability: 100,
    recursion: {
      prevent_incoming: false,
      prevent_outgoing: false,
      delay_until: null,
    },
    effect: {
      sticky: null,
      cooldown: null,
      delay: null,
    },
    ...overrides,
  };
}

/** A Regex claiming Workshop identity keeps strict, field-level diagnostics. */
const CLAIMED_REGEX_NAME = '[MOD][Private Regex][1.0.0][mod:publisher.example#0123456789abcdef]'
  + '[entry_01890d57-02d8-7cc1-98a1-123456789abc]';

function rawRegex() {
  return {
    id: '123e4567-e89b-42d3-a456-426614174000',
    scriptName: 'Environment Regex',
    disabled: false,
    findRegex: '/foo/g',
    replaceString: 'bar',
    trimStrings: [],
    placement: [1],
    markdownOnly: true,
    promptOnly: true,
    runOnEdit: false,
    substituteRegex: 2,
    minDepth: null,
    maxDepth: null,
  };
}

function characterRegexCapture(rawRegexes: readonly unknown[]) {
  return {
    target: { sessionIndex: 2, avatar: 'character.png' },
    rawRegexes,
  };
}

async function readRegexes(adapter: ReturnType<typeof createSillyTavernWorkshopAdapter>) {
  return (await runPromise(adapter.captureCharacterRegexes())).regexes;
}

function createHost(
  worldbooks: Readonly<Record<string, readonly unknown[]>>,
) {
  return {
    getCurrentCharacterId: () => 'character.png',
    getCurrentCharacterName: () => 'Character',
    getWorldbookNames: () => Object.keys(worldbooks),
    getCharWorldbookNames: () => ({
      primary: 'Current',
      additional: [],
    }),
    getWorldbook: (name: unknown) => worldbooks[String(name)],
    readWorkshopWorldbookSnapshot: (name: unknown) => (
      Object.prototype.hasOwnProperty.call(worldbooks, String(name))
        ? {
            status: 'present',
            raw: JSON.parse(JSON.stringify({
              entries: worldbooks[String(name)],
            })),
            entries: worldbooks[String(name)],
          }
        : { status: 'absent' }
    ),
    captureWorkshopCharacterRegexes: () => characterRegexCapture([]),
    captureWorkshopRegexExecution: () => ({
      extensionEnabled: true,
      characterAllowed: true,
      activePreset: null,
    }),
    getWorkshopGlobalRegexes: () => [],
    getWorkshopPresetRegexes: () => [],
    mutateWorkshopCharacterRegexes: () => undefined,
    setWorkshopWorldbookEntriesEnabled: () => undefined,
    createOrReplaceWorldbook: () => undefined,
    rebindWorkshopCharacterWorldbooks: () => undefined,
  };
}

describe('SillyTavern Workshop adapter', () => {
  it.each([
    ['character-bindings-unsynchronized', undefined, 'data is incompatible'],
    ['host-request-failed', undefined, 'request failed'],
    ['host-http-error', 403, 'request was rejected'],
  ] as const)('retains %s from an independently evaluated owner error', async (reason, providerStatus, message) => {
    const foreignError: unknown = runInNewContext(`Object.assign(new TypeError('private host detail'), {
      code: 'DAOYUAN_WORKSHOP_HOST_FAILURE', owner: 'daoyuan-workshop-tavern-owner', reason, providerStatus,
    })`, { reason, providerStatus });
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getCharWorldbookNames: () => { throw foreignError; },
    });
    const error = await runPromise(adapter.scanOwnership()).catch((error: unknown) => error);
    expect(error).toMatchObject({ message: expect.stringContaining(message), cause: foreignError, diagnostic: {
      stage: 'ownership-scan', field: 'worldbook-bindings', reason,
      ...(providerStatus === undefined ? {} : { providerStatus }),
    } });
    expect(JSON.stringify((error as WorkshopTavernAdapterError).diagnostic)).not.toContain('private host detail');
  });

  it('preserves the classified cause inside the existing not-submitted owner wrapper', async () => {
    const foreignError: unknown = runInNewContext(`Object.assign(new TypeError('not submitted', {
      cause: Object.assign(new TypeError('private response'), {
        code: 'DAOYUAN_WORKSHOP_HOST_FAILURE', owner: 'daoyuan-workshop-tavern-owner',
        reason: 'host-http-error', providerStatus: 503,
      }),
    }), { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED', owner: 'daoyuan-workshop-tavern-owner' })`);
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }), getCharWorldbookNames: () => { throw foreignError; },
    });
    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      submission: 'not-submitted',
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-http-error', providerStatus: 503 },
    });
  });

  it('still delivers a classified failure when a foreign error property throws', async () => {
    const foreignError = Object.defineProperty({
      code: 'DAOYUAN_WORKSHOP_HOST_FAILURE', owner: 'daoyuan-workshop-tavern-owner',
    }, 'reason', { get() { throw new Error('broken error getter'); } });
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }), getCharWorldbookNames: () => { throw foreignError; },
    });
    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      code: 'WORKSHOP_TAVERN_ADAPTER_INCOMPATIBLE',
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'unexpected-error' },
    });
  });

  it('does not accept arbitrary diagnostic text from a foreign owner error', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getCharWorldbookNames: () => { throw {
        code: 'DAOYUAN_WORKSHOP_HOST_FAILURE', owner: 'daoyuan-workshop-tavern-owner', reason: 'private worldbook name',
      }; },
    });
    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({ diagnostic: {
      stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'unexpected-error',
    } });
  });

  it('fails closed when the current owner bridge contract is incomplete', () => {
    expect(() => createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopRegexExecution: undefined,
    })).toThrow('SillyTavern host is incompatible');
  });

  it('does not project unrelated Worldbooks during ownership scanning', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({ name: 'Current lore' })],
      Eldoria: [
        { name: 'Unrelated malformed legacy entry', content: 'private body' },
      ],
      'Legacy Legal': [rawWorldbookEntry()],
    }));

    await expect(runPromise(adapter.scanOwnership())).resolves.toMatchObject({
      characterId: 'character.png',
      worldbookNames: ['Current', 'Eldoria', 'Legacy Legal'],
      ownershipWorldbooks: [],
    });
    await expect(runPromise(adapter.readWorldbook('Legacy Legal'))).resolves.toMatchObject({
      entries: [{
        strategy: {
          keysSecondary: {
            logic: 'and_any',
          },
        },
      }],
    });
  });

  it('fails closed for duplicate or missing reserved ownership bindings', async () => {
    const duplicate = createHost({ Current: [] });
    await expect(runPromise(createSillyTavernWorkshopAdapter({
      ...duplicate,
      getCharWorldbookNames: () => ({
        primary: 'Current',
        additional: [
          'DaoYuan Workshop · missing',
          'DaoYuan Workshop · missing',
        ],
      }),
    }).scanOwnership())).rejects.toMatchObject({
      diagnostic: {
        stage: 'ownership-scan',
        field: 'worldbook-bindings',
      },
    });

    await expect(runPromise(createSillyTavernWorkshopAdapter({
      ...duplicate,
      getCharWorldbookNames: () => ({
        primary: 'Current',
        additional: ['DaoYuan Workshop · missing'],
      }),
    }).scanOwnership())).rejects.toMatchObject({
      diagnostic: {
        stage: 'ownership-scan',
        field: 'worldbook-bindings',
      },
    });
  });

  it.each([false, true])('does not discover non-prefix renamed controls even when bound: %s', async (bound) => {
    const binding = workshopTavernCharacterBindingCodec.encode({
      kind: 'character-binding',
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      characterId: 'character.png',
    });
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({
        Current: [],
        'Renamed installation': [rawWorldbookEntry({
          uid: 12,
          name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
          extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: binding },
        })],
      }),
      getCharWorldbookNames: () => ({
        primary: 'Current', additional: bound ? ['Renamed installation'] : [],
      }),
    });

    await expect(runPromise(adapter.scanOwnership())).resolves.toMatchObject({
      bindings: { primary: 'Current', additional: bound ? ['Renamed installation'] : [] },
      ownershipWorldbooks: [],
    });
  });

  it('requests ownership projection without requiring ordinary content', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [], 'DaoYuan Workshop · installation': [] }),
      getWorldbook: (name: unknown, options: unknown) => {
        if (
          typeof options !== 'object' || options === null
          || !('scope' in options) || options.scope !== 'ownership'
        ) throw new Error('Ordinary content cannot be projected');
        return name === 'Current'
          ? []
          : [rawWorldbookEntry({ name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME })];
      },
    });

    await expect(runPromise(adapter.scanOwnership())).resolves.toMatchObject({
      ownershipWorldbooks: [{
        name: 'DaoYuan Workshop · installation',
        controls: [{ kind: 'binding', status: 'valid' }],
      }],
    });
  });

  it('does not charge ordinary entries or empty reserved books to control budgets', async () => {
    const ordinaryBooks = Object.fromEntries(Array.from(
      { length: WORKSHOP_TAVERN_READ_LIMITS.worldbooks + 1 },
      (_, index) => [`DaoYuan Workshop · ordinary ${index}`, []],
    ));
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      ...ordinaryBooks,
      'DaoYuan Workshop · managed': [
        ...Array.from(
          { length: WORKSHOP_TAVERN_READ_LIMITS.entries + 1 },
          () => ({ name: 'Ordinary malformed entry', content: null }),
        ),
        rawWorldbookEntry({ name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME }),
      ],
    }));

    const scan = await runPromise(adapter.scanOwnership());
    expect(scan.ownershipWorldbooks).toContainEqual({
      name: 'DaoYuan Workshop · managed',
      controls: [{ kind: 'binding', status: 'valid', entry: expect.any(Object) }],
    });
  });

  it.each([
    ['control entries', {
      'DaoYuan Workshop · installation': Array.from(
        { length: WORKSHOP_TAVERN_READ_LIMITS.entries + 1 },
        () => ({ name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME }),
      ),
    }, 'worldbook-control-entry'],
    ['control books', Object.fromEntries(Array.from(
      { length: WORKSHOP_TAVERN_READ_LIMITS.worldbooks + 1 },
      (_, index) => [`DaoYuan Workshop · installation ${index}`, [
        { name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME },
      ]],
    )), 'worldbook-names'],
    ['book names', Object.fromEntries(Array.from(
      { length: WORKSHOP_TAVERN_READ_LIMITS.worldbookNames + 1 },
      (_, index) => [`Ordinary book ${index}`, []],
    )), 'worldbook-names'],
  ] as const)('rejects ownership scans exceeding the %s limit', async (_label, books, field) => {
    const adapter = createSillyTavernWorkshopAdapter(createHost(books));

    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field },
    });
  });

  it('retains complete control evidence beyond the old control count and worldbook limits', async () => {
    const names = Array.from({ length: 257 }, (_, index) => `DaoYuan Workshop · installation ${index}`);
    const adapter = createSillyTavernWorkshopAdapter(createHost(Object.fromEntries(names.map((name) => [
      name, Array.from({ length: 16 }, () => ({ name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME })),
    ]))));

    const scan = await runPromise(adapter.scanOwnership());

    expect(scan.ownershipWorldbooks).toEqual(names.map((name) => ({
      name,
      controls: Array.from({ length: 16 }, () => ({ kind: 'binding', status: 'invalid' })),
    })));
  });

  it('rejects an unreadable reserved orphan book', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ 'DaoYuan Workshop · unbound': [] }),
      getWorldbook: () => Promise.reject(new Error('Worldbook request failed')),
    });

    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry' },
    });
  });

  it('rejects duplicate candidate names', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ First: [], Second: [] }),
      getCharWorldbookNames: () => ({ primary: 'Current', additional: [] }),
      getWorldbookNames: () => ['DaoYuan Workshop · duplicate', 'Second', 'DaoYuan Workshop · duplicate'],
    });

    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-names' },
    });
  });

  it.each([
    ['getWorldbook', 'worldbook-control-entry'],
    ['getCharWorldbookNames', 'worldbook-bindings'],
  ] as const)('identifies an unsettled %s read at the 30 second host deadline', async (hostOperation, field) => {
    const timers = createVirtualTimers();
    let stalled!: (signal: AbortSignal) => void;
    const read = new Promise<AbortSignal>((resolve) => { stalled = resolve; });
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ 'DaoYuan Workshop · unreadable': [] }),
      // Never answers; the options that come last carry the read's signal.
      [hostOperation]: (...args: unknown[]) => {
        stalled((args.at(-1) as { signal: AbortSignal }).signal);
        return new Promise<never>(() => undefined);
      },
    }, { timers: timers.port });
    const outcome = Promise.allSettled([runPromise(adapter.scanOwnership())]);
    // The deadline is armed before the host is asked.
    const signal = await read;

    timers.advance(29_999);
    expect(signal.aborted).toBe(false);
    timers.advance(1);
    expect(signal.aborted).toBe(true);

    expect(await outcome).toEqual([{
      status: 'rejected', reason: expect.objectContaining({
        code: 'WORKSHOP_TAVERN_ADAPTER_INCOMPATIBLE',
        diagnostic: { stage: 'ownership-scan', field, reason: 'host-operation-timeout' },
        cause: expect.objectContaining({
          hostOperation, timeoutMs: 30_000, elapsedMs: 30_000,
          ...(hostOperation === 'getWorldbook' ? { worldbookName: 'DaoYuan Workshop · unreadable' } : {}),
        }),
      }),
    }]);
  });

  it('reports how late the deadline timer fired, to tell a blocked page from a slow host', async () => {
    const virtual = createVirtualTimers();
    // The page was busy: a timer due at 30 000 ms runs when the clock reads 30 250 ms.
    let blockedMs = 0;
    const timers: typeof virtual.port = {
      ...virtual.port,
      now: () => virtual.port.now() + blockedMs,
      setTimeout: (callback, delayMs) => virtual.port.setTimeout(() => {
        blockedMs += 250;
        callback();
      }, delayMs),
    };
    let asked!: () => void;
    const read = new Promise<void>((resolve) => { asked = resolve; });
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ 'DaoYuan Workshop · unreadable': [] }),
      getWorldbook: () => {
        asked();
        return new Promise<never>(() => undefined);
      },
    }, { timers });
    const outcome = runPromise(adapter.scanOwnership()).catch((error: unknown) => error);
    await read;
    virtual.advance(30_000);

    expect(await outcome).toMatchObject({
      cause: { hostOperation: 'getWorldbook', elapsedMs: 30_250, timerLagMs: 250 },
    });
  });

  it('names the host operation and timing of a read that fails before its deadline', async () => {
    const original = new TypeError('Worldbook request failed');
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ 'DaoYuan Workshop · unreadable': [] }),
      getWorldbook: () => Promise.reject(original),
    });

    await expect(runPromise(adapter.scanOwnership())).rejects.toMatchObject({
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry' },
      // The original failure keeps its identity; only the timing is added.
      cause: original,
    });
    expect(original).toMatchObject({
      hostOperation: 'getWorldbook',
      worldbookName: 'DaoYuan Workshop · unreadable',
      hostPhase: 'settled-with-error',
      deadlineMs: 30_000,
      elapsedMs: expect.any(Number),
    });
  });

  it('keeps malformed reserved control entries visible to ownership checks', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [],
      'DaoYuan Workshop · malformed': [rawWorldbookEntry({
        name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
        strategy: {
          type: 'selective',
          keys: [],
          keys_secondary: {
            logic: 'unsupported',
            keys: [],
          },
          scan_depth: 'same_as_global',
        },
        extra: {
          daoyuanWorkshop: {
            schemaVersion: 1,
            data: { private: 'must remain controller-local' },
          },
        },
      })],
    }));

    const scan = await runPromise(adapter.scanOwnership());

    expect(scan.ownershipWorldbooks).toContainEqual({
      name: 'DaoYuan Workshop · malformed',
      controls: [{ kind: 'binding', status: 'invalid' }],
    });
  });

  it('keeps owner metadata internal and classifies strict control drift safely', async () => {
    const reservedName = 'DaoYuan Workshop · observed-control';
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({
        Current: [rawWorldbookEntry({
          extra: { anotherExtension: { private: true } },
        })],
        [reservedName]: [rawWorldbookEntry({
          name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
          position: {
            type: 'at_depth',
            role: 'system',
            depth: 1.5,
            order: 100,
          },
          extra: {
            daoyuanWorkshop: {
              schemaVersion: 1,
              data: { private: 'must remain controller-local' },
            },
          },
        })],
      }),
      getCharWorldbookNames: () => ({
        primary: 'Current',
        additional: [reservedName],
      }),
    });

    const primary = await runPromise(adapter.readWorldbook('Current'));
    expect(primary.entries[0]).not.toHaveProperty('extra');
    await expect(runPromise(adapter.scanOwnership())).resolves.toMatchObject({
      ownershipWorldbooks: [{
        name: reservedName,
        controls: [{ kind: 'binding', status: 'invalid' }],
      }],
    });
  });

  it('round-trips every controlled ledger field without exposing unrelated metadata', async () => {
    const entryIdentity = {
      schemaVersion: 1,
      data: { packageId: 'mod:example', entryId: 'example-entry' },
    };
    const ledger = {
      schemaVersion: 1,
      data: { private: 'ledger' },
    };
    const componentSelection = {
      schemaVersion: 1,
      data: { private: 'component-selection' },
    };
    const replaceWorldbook = vi.fn();
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({
      Current: [rawWorldbookEntry({
        name: WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
        extra: {
          [WORKSHOP_TAVERN_EXTRA_KEY]: ledger,
          [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: componentSelection,
          daoyuanWorkshopEntry: entryIdentity,
          anotherExtension: { private: 'must-not-cross-the-adapter' },
        },
      })],
      }),
      createOrReplaceWorldbook: replaceWorldbook,
    });

    const worldbook = await runPromise(adapter.readWorldbook('Current'));
    expect(worldbook).toMatchObject({
      entries: [{
        extra: {
          [WORKSHOP_TAVERN_EXTRA_KEY]: ledger,
          [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: componentSelection,
          daoyuanWorkshopEntry: entryIdentity,
        },
      }],
    });
    expect(worldbook.entries[0]?.extra).not.toHaveProperty('anotherExtension');

    const entry = worldbook.entries[0]!;
    await runPromise(adapter.replaceWorldbook('Current', worldbook, [{
      ...entry,
      extra: {
        ...entry.extra,
        anotherExtension: { private: 'must-not-cross-the-adapter' },
      },
    }]));

    expect(replaceWorldbook).toHaveBeenCalledWith(
      'Current',
      [expect.objectContaining({
        extra: {
          [WORKSHOP_TAVERN_EXTRA_KEY]: ledger,
          [WORKSHOP_TAVERN_COMPONENT_SELECTION_EXTRA_KEY]: componentSelection,
          daoyuanWorkshopEntry: entryIdentity,
        },
      })],
      { render: 'debounced' },
      expect.any(String),
      undefined,
    );
    const writtenEntries = replaceWorldbook.mock.calls[0]?.[1];
    expect(writtenEntries?.[0]?.extra).not.toHaveProperty('anotherExtension');
  });

  it('round-trips every hidden field supported by the JS-Slash-Runner writer', async () => {
    const hiddenFields = {
      outletName: '剧情出口',
      group: 'weighted-group',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'automation-1',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'continue'],
      ignoreBudget: true,
    };
    const replaceWorldbook = vi.fn();
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({
        Current: [rawWorldbookEntry(hiddenFields)],
      }),
      createOrReplaceWorldbook: replaceWorldbook,
    });

    const worldbook = await runPromise(adapter.readWorldbook('Current'));
    expect(worldbook.entries[0]).toMatchObject(hiddenFields);

    await runPromise(adapter.replaceWorldbook('Current', worldbook, worldbook.entries));
    expect(replaceWorldbook).toHaveBeenCalledWith(
      'Current',
      [expect.objectContaining(hiddenFields)],
      { render: 'debounced' },
      expect.any(String),
      undefined,
    );
  });

  it('normalizes raw character Regex values produced by the Tavern editor', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([{
        id: 'LEGACY-IMPORTED-ID',
        scriptName: 'Locally edited Regex',
        disabled: false,
        findRegex: '/foo/gu',
        replaceString: 'bar',
        trimStrings: [],
        substituteRegex: 2,
        minDepth: Number.NaN,
        maxDepth: Number.POSITIVE_INFINITY,
      }]),
    });

    await expect(readRegexes(adapter)).resolves.toEqual([{
      id: 'LEGACY-IMPORTED-ID',
      scriptName: 'Locally edited Regex',
      enabled: true,
      findRegex: '/foo/gu',
      replaceString: 'bar',
      trimStrings: [],
      source: {
        userInput: false,
        aiOutput: false,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: { display: false, prompt: false },
      runOnEdit: false,
      substituteRegex: 2,
      minDepth: null,
      maxDepth: null,
    }]);
  });

  it.each([
    ['omitted by an older owner bridge', {}],
    ['in a shape this reader cannot decode', { synchronization: { loaded: 'partially-read', storedItemCount: 1 } }],
  ])('keeps a script capture whose synchronization evidence is %s', async (_case, evidence) => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterScripts: () => ({
        target: { sessionIndex: 2, avatar: 'character.png' },
        rawTrees: [],
        hostScriptIds: [],
        synchronized: false,
        ...evidence,
      }),
    });

    const capture = await runPromise(adapter.captureCharacterScripts());
    expect(capture).toMatchObject({ synchronized: false, rawTrees: [] });
    expect(capture).not.toHaveProperty('synchronization');
  });

  it('captures character Regex replacement text through the read text boundary', async () => {
    const diagnosedReplacementLength = 656_257;
    const textLimit = WORKSHOP_CONTENT_LIMITS.text;
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([
        {
          id: 'diagnosed-local-regex',
          scriptName: 'Diagnosed local Regex',
          replaceString: 'a'.repeat(diagnosedReplacementLength),
        },
        {
          id: 'boundary-local-regex',
          scriptName: 'Boundary local Regex',
          replaceString: 'b'.repeat(textLimit),
        },
      ]),
    });

    const regexes = await readRegexes(adapter);

    expect(regexes.map((regex) => regex.replaceString.length)).toEqual([
      diagnosedReplacementLength,
      textLimit,
    ]);
  });

  it.each(['character', 'global', 'preset'] as const)(
    'reads a full %s Regex collection beyond the old mutation capacity', async (scope) => {
      const regexes = Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.entries }, (_, index) => ({
        ...rawRegex(), id: `observed-${index}`, disabled: true,
      }));
      const adapter = createSillyTavernWorkshopAdapter({
        ...createHost({ Current: [] }),
        captureWorkshopCharacterRegexes: () => characterRegexCapture(regexes),
        getWorkshopGlobalRegexes: () => regexes,
        getWorkshopPresetRegexes: () => regexes,
      });
      const observed = scope === 'character'
        ? await readRegexes(adapter)
        : (await runPromise(scope === 'global' ? adapter.readGlobalRegexes() : adapter.readPresetRegexes())).locators;

      expect(observed.map(({ id }) => id)).toEqual(regexes.map(({ id }) => id));
      expect(observed.every(({ enabled }) => !enabled)).toBe(true);
    },
  );

  it.each(['worldbook', 'character', 'global', 'preset'] as const)(
    'rejects an over-capacity %s observed collection', async (scope) => {
      const entries = Array.from({ length: WORKSHOP_TAVERN_READ_LIMITS.entries + 1 }, (_, index) => (
        scope === 'worldbook'
          ? rawWorldbookEntry({ uid: index })
          : { ...rawRegex(), id: `observed-${index}` }
      ));
      const adapter = createSillyTavernWorkshopAdapter({
        ...createHost({ Current: entries }),
        captureWorkshopCharacterRegexes: () => characterRegexCapture(entries),
        getWorkshopGlobalRegexes: () => entries,
        getWorkshopPresetRegexes: () => entries,
      });

      await expect(runPromise<unknown, unknown>(scope === 'worldbook'
        ? adapter.readWorldbook('Current')
        : scope === 'character'
          ? adapter.captureCharacterRegexes()
          : scope === 'global' ? adapter.readGlobalRegexes() : adapter.readPresetRegexes()))
        .rejects.toMatchObject({ diagnostic: {
          stage: 'content-projection', reason: 'size-limit-exceeded',
        } });
    },
  );

  it('reads large disabled worldbook observations while rejecting oversized control entries', async () => {
    const content = 'x'.repeat(WORKSHOP_CONTENT_LIMITS.text);
    const keys = Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords }, (_, index) => (
      `${index}`.padEnd(WORKSHOP_CONTENT_LIMITS.keyword, 'k')
    ));
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({
        enabled: false, content,
        strategy: {
          type: 'selective', keys, keys_secondary: { keys: [] }, scan_depth: 'same_as_global',
        },
      })],
      'DaoYuan Workshop · damaged installation': [rawWorldbookEntry({
        name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME, content: `${content}x`,
      })],
    }));

    expect((await runPromise(adapter.readWorldbook('Current'))).entries[0]).toMatchObject({
      enabled: false, content, strategy: { keys },
    });
    expect((await runPromise(adapter.scanOwnership())).ownershipWorldbooks).toEqual([{
      name: 'DaoYuan Workshop · damaged installation', controls: [{ kind: 'binding', status: 'invalid' }],
    }]);
  });

  it('captures long extension-managed Worldbook titles byte-for-byte', async () => {
    const metadata = (length: number) => {
      const prefix = '<!--ACU_AGENT_WORLDBOOK_TAKEOVER_META_START{"note":"';
      const suffix = '"}ACU_AGENT_WORLDBOOK_TAKEOVER_META_END-->';
      return `${prefix}${'注'.repeat(length - prefix.length - suffix.length)}${suffix}`;
    };
    const names = [
      ['人物详情：辟易川', 1_945],
      ['半步超脱', 1_746],
      ['人物详情：卡斯蒂利亚_哈布斯堡', 1_045],
      ['边界', WORKSHOP_CONTENT_LIMITS.name],
    ].map(([title, length]) => `${title}${metadata(Number(length) - String(title).length)}`);
    const writes: unknown[] = [];
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({
        Current: names.map((name, uid) => rawWorldbookEntry({ uid, name })),
      }),
      setWorkshopWorldbookEntriesEnabled: (...args: unknown[]) => { writes.push(args); },
    });

    const entries = (await runPromise(adapter.readWorldbook('Current'))).entries;

    expect(entries.map(({ name }) => name)).toEqual(names);
    expect(writes).toEqual([]);
  });

  it('rejects a Worldbook title above the observed name limit', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({ name: 'x'.repeat(WORKSHOP_CONTENT_LIMITS.name + 1) })],
    }));

    await expect(runPromise(adapter.readWorldbook('Current'))).rejects.toMatchObject({ diagnostic: {
      stage: 'content-projection', field: 'worldbook-entry', reason: 'size-limit-exceeded',
    } });
  });

  it('sends an in-place rewrite only through the apply writer that keeps host fields', async () => {
    const projection = { name: 'Current', entries: [], unusableItems: [], rawFingerprint: '{"entries":{}}' };
    const entry = {
      uid: 7,
      name: 'Resource',
      enabled: true,
      strategy: { type: 'constant' as const, keys: [], keysSecondary: { logic: 'and_any' as const, keys: [] }, scanDepth: 'same_as_global' as const },
      position: { type: 'at_depth' as const, role: 'system' as const, depth: 4, order: 100 },
      content: 'patched resource',
      probability: 100,
      recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
      effect: { sticky: null, cooldown: null, delay: null },
      outletName: '',
      group: '',
      groupOverride: false,
      groupWeight: 100,
      useGroupScoring: 'same_as_global' as const,
      matchWholeWords: null,
      caseSensitive: null,
      automationId: '',
      matchPersonaDescription: false,
      matchCharacterDescription: false,
      matchCharacterPersonality: false,
      matchCharacterDepthPrompt: false,
      matchScenario: false,
      matchCreatorNotes: false,
      triggers: [],
      ignoreBudget: false,
      extra: { vendor: 'not sent' },
    };
    const rewrites: unknown[] = [];
    const switches: unknown[] = [];
    const applyWorldbookWrites = {
      createOrReplaceWorldbook: () => undefined,
      setWorkshopWorldbookEntriesEnabled: (...args: unknown[]) => { switches.push(args); },
      rewriteWorkshopWorldbookEntries: (...args: unknown[]) => { rewrites.push(args); },
      rebindWorkshopCharacterWorldbooks: () => undefined,
    };
    const adapter = createSillyTavernWorkshopAdapter({ ...createHost({ Current: [] }), applyWorldbookWrites });
    expect(adapter.rewritesWorldbookEntries).toBe(true);

    await runPromise(adapter.setWorldbookEntriesEnabled('Current', [
      { uid: 7, expectedEnabled: false, enabled: false, entry },
      { uid: 8, expectedEnabled: true, enabled: false },
    ], projection));

    expect(switches).toEqual([]);
    expect(rewrites).toEqual([['Current', [
      { uid: 7, expectedEnabled: false, enabled: false, entry: expect.objectContaining({
        uid: 7, name: 'Resource', enabled: false, content: 'patched resource',
      }) },
      { uid: 8, expectedEnabled: true, enabled: false },
    ], projection.rawFingerprint, undefined]]);
    // Host metadata stays with the stored entry: none is sent.
    expect(JSON.stringify(rewrites)).not.toContain('not sent');

    // A bridge released before in-place replacement cannot rewrite: nothing is submitted.
    const { rewriteWorkshopWorldbookEntries: _rewrite, ...olderWrites } = applyWorldbookWrites;
    const older = createSillyTavernWorkshopAdapter({ ...createHost({ Current: [] }), applyWorldbookWrites: olderWrites });
    expect(older.rewritesWorldbookEntries).toBe(false);
    await expect(runPromise(older.setWorldbookEntriesEnabled('Current', [
      { uid: 7, expectedEnabled: false, enabled: false, entry },
    ], projection))).rejects.toMatchObject({ diagnostic: { reason: 'host-capability-unavailable' } });
    expect(switches).toEqual([]);
  });

  it('keeps the established Worldbook mutation count limit', async () => {
    const writes: unknown[] = [];
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      setWorkshopWorldbookEntriesEnabled: (...args: unknown[]) => { writes.push(args); },
    });

    await expect(runPromise(adapter.setWorldbookEntriesEnabled('Current', Array.from({
      length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries + 1,
    }, (_, uid) => ({ uid, expectedEnabled: false, enabled: true }))))).rejects.toBeInstanceOf(ZodError);
    expect(writes).toEqual([]);
  });

  it.each([
    ['findRegex', 'character-regex.find-regex'],
    ['replaceString', 'character-regex.replace-string'],
  ] as const)(
    'reports an over-limit character Regex %s without exposing content',
    async (rawField, diagnosticField) => {
      const privatePrefix = 'secret正文';
      const overLimitText = privatePrefix + 'x'.repeat(
        WORKSHOP_CONTENT_LIMITS.text + 1 - privatePrefix.length,
      );
      const adapter = createSillyTavernWorkshopAdapter({
        ...createHost({ Current: [] }),
        captureWorkshopCharacterRegexes: () => characterRegexCapture([{
          id: 'over-limit-local-regex',
          scriptName: CLAIMED_REGEX_NAME,
          [rawField]: overLimitText,
        }]),
      });

      const error = await readRegexes(adapter).catch(
        (reason: unknown) => reason,
      );

      expect(error).toBeInstanceOf(WorkshopTavernAdapterError);
      expect((error as WorkshopTavernAdapterError).diagnostic).toEqual({
        stage: 'content-projection',
        field: diagnosticField,
        reason: 'size-limit-exceeded',
      });
      expect((error as WorkshopTavernAdapterError).cause)
        .toBeInstanceOf(ZodError);
    },
  );

  it('does not misclassify malformed Regex text as a size failure', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([{
        id: 'malformed-local-regex',
        scriptName: CLAIMED_REGEX_NAME,
        findRegex: 42,
      }]),
    });

    const error = await readRegexes(adapter).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(WorkshopTavernAdapterError);
    expect(error).toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.find-regex',
      },
    });
    // Workshop owns a Regex claiming its identity, so this never reads as a third party's.
    expect((error as WorkshopTavernAdapterError).diagnostic)
      .toHaveProperty('reason', 'source-regex-ledger-mismatch');
  });

  it('rejects unsupported character Regex depth types without guessing coercions', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([{
        id: 'legacy-id',
        scriptName: CLAIMED_REGEX_NAME,
        minDepth: '5',
      }]),
    });

    const error = await readRegexes(adapter).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(WorkshopTavernAdapterError);
    expect(error).toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.depth',
      },
    });
    expect(JSON.stringify((error as WorkshopTavernAdapterError).diagnostic))
      .not.toContain('5');
  });

  it('carries exact raw Regex preconditions into the owner mutation', async () => {
    const raw = {
      id: 'LEGACY-IMPORTED-ID',
      scriptName: 'Locally edited Regex',
      disabled: false,
      substituteRegex: 2,
      hostOnly: { preserve: true },
    };
    const current = [raw];
    const mutate = vi.fn(() => undefined);
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture(current),
      mutateWorkshopCharacterRegexes: mutate,
    });
    const capture = await runPromise(adapter.captureCharacterRegexes());
    const expected = capture.regexes[0]!;

    await runPromise(adapter.mutateCharacterRegexes({
      capture,
      removals: [],
      updates: [{ kind: 'enabled', expected, enabled: false }],
      managedOrderIds: [],
    }));

    expect(mutate).toHaveBeenCalledWith({
      target: capture.target,
      expectedRawRegexes: capture.rawRegexes,
      removals: [],
      updates: [{
        id: raw.id,
        scriptName: raw.scriptName,
        expectedScriptName: raw.scriptName,
        expected: raw,
        mode: 'merge',
        fields: { disabled: true },
      }],
      managedOrderIds: [],
    }, undefined);

    mutate.mockImplementationOnce(() => {
      throw Object.assign(new TypeError('target changed'), {
        code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT',
        owner: 'daoyuan-workshop-tavern-owner',
      });
    });
    await expect(runPromise(adapter.mutateCharacterRegexes({
      capture,
      removals: [],
      updates: [{ kind: 'enabled', expected, enabled: false }],
      managedOrderIds: [],
    }))).rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
  });

  it('re-renders the chat through the owner, and leaves an older owner to its own reload', async () => {
    const reload = vi.fn(async (_characterId: unknown) => undefined);
    await runPromise(createSillyTavernWorkshopAdapter({ ...createHost({ Current: [] }), reloadWorkshopChat: reload })
      .reloadChat!('character.png'));
    expect(reload).toHaveBeenCalledExactlyOnceWith('character.png');

    await expect(runPromise(createSillyTavernWorkshopAdapter(createHost({ Current: [] })).reloadChat!('character.png')))
      .resolves.toBeUndefined();
  });

  it('refuses an update that addresses a duplicated Regex ID before calling the owner', async () => {
    const mutate = vi.fn(() => undefined);
    const regex = rawRegex();
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([regex, { ...regex, scriptName: 'Copy' }]),
      mutateWorkshopCharacterRegexes: mutate,
    });
    const capture = await runPromise(adapter.captureCharacterRegexes());
    expect(capture.regexes).toHaveLength(2);

    await expect(runPromise(adapter.mutateCharacterRegexes({
      capture,
      removals: [],
      updates: [{ kind: 'enabled', expected: capture.regexes[0]!, enabled: false }],
      managedOrderIds: [],
    }))).rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('allows a new UUID beside an existing same-name Regex', async () => {
    const marker = 'DaoYuan Workshop · package · entry · 1';
    const mutate = vi.fn(() => undefined);
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([{
        id: '123E4567-E89B-42D3-A456-426614174000',
        scriptName: marker,
      }]),
      mutateWorkshopCharacterRegexes: mutate,
    });

    const capture = await runPromise(adapter.captureCharacterRegexes());
    await expect(runPromise(adapter.mutateCharacterRegexes({
      capture,
      removals: [],
      updates: [{
        kind: 'content',
        expected: null,
        regex: {
          id: '123e4567-e89b-42d3-a456-426614174000',
          scriptName: marker,
          enabled: true,
          findRegex: '',
          replaceString: '',
          trimStrings: [],
          source: {
            userInput: false,
            aiOutput: false,
            slashCommand: false,
            worldInfo: false,
            reasoning: false,
          },
          destination: { display: false, prompt: false },
          runOnEdit: false,
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
        },
        preserveUnknownFields: false,
      }],
      managedOrderIds: ['123e4567-e89b-42d3-a456-426614174000'],
    }))).resolves.toBeUndefined();
    expect(mutate).toHaveBeenCalledOnce();
  });

  it('observes entries without a raw book and refuses to use that observation as a write precondition', async () => {
    const host = createHost({ Current: [rawWorldbookEntry()] });
    const adapter = createSillyTavernWorkshopAdapter(host);
    const observed = await runPromise(adapter.readWorldbook('Current', { observationOnly: true }));
    expect(observed.entries).toHaveLength(1);
    expect(observed.rawFingerprint).toBeUndefined();
    await expect(runPromise(adapter.replaceWorldbook('Current', observed, observed.entries)))
      .rejects.toBeInstanceOf(WorkshopTavernMutationConflictError);
  });

  it('carries the captured Worldbook identity and binding preconditions to the owner', async () => {
    const rawWorldbook = {
      entries: { 0: { uid: 0, hostOnly: { preserve: true } } },
      hostOnly: { preserve: true },
    };
    const readSnapshot = vi.fn(() => ({
      status: 'present',
      raw: rawWorldbook,
      entries: [rawWorldbookEntry()],
    }));
    const replace = vi.fn(() => undefined);
    const rebind = vi.fn(() => undefined);
    const host = {
      ...createHost({ Current: [rawWorldbookEntry()] }),
      readWorkshopWorldbookSnapshot: readSnapshot,
      createOrReplaceWorldbook: replace,
      rebindWorkshopCharacterWorldbooks: rebind,
    };
    const adapter = createSillyTavernWorkshopAdapter(host);
    const expected = await runPromise(adapter.readWorldbook('Current'));
    // The fingerprint is the whole raw book, so unmodelled fields are part of it.
    expect(JSON.parse(expected.rawFingerprint!)).toEqual(rawWorldbook);
    readSnapshot.mockClear();

    await runPromise(adapter.replaceWorldbook('Current', expected, expected.entries));
    // The owner makes the one fresh read; the adapter reads nothing itself.
    expect(replace).toHaveBeenCalledWith(
      'Current',
      expect.any(Array),
      { render: 'debounced' },
      expected.rawFingerprint,
      undefined,
    );
    await runPromise(adapter.replaceWorldbook('Created', null, []));
    expect(replace).toHaveBeenLastCalledWith('Created', [], { render: 'debounced' }, null, undefined);
    expect(readSnapshot).not.toHaveBeenCalled();

    const expectedBindings = { primary: 'Current', additional: [] };
    const targetBindings = {
      primary: 'Current',
      additional: ['DaoYuan Workshop · managed'],
    };
    await runPromise(adapter.rebindCurrentCharacter(
      'character.png',
      expectedBindings,
      targetBindings,
    ));
    expect(rebind).toHaveBeenCalledWith(
      'character.png',
      expectedBindings,
      targetBindings,
      undefined,
    );

    // A capture of another book is not a precondition for this one.
    replace.mockClear();
    const refused = await runPromise(adapter.replaceWorldbook(
      'Other',
      expected,
      expected.entries,
    )).catch((cause: unknown) => cause);
    expect(refused).toBeInstanceOf(WorkshopTavernMutationConflictError);
    // The adapter's own guard, before the owner sees the write.
    expect(refused).toMatchObject({
      conflict: 'target-changed', reason: 'conflict-target-changed',
    });
    expect(readHostFailureEvidence(refused)).toMatchObject({
      conflictOrigin: 'mutation-incompatible', conflictCheckpoint: 'mutation-admission',
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it('states the guard an owner names for its refusal, never free text in its place', async () => {
    const refuse = async (marker: object) => {
      const owner = createSillyTavernWorkshopAdapter({
        ...createHost({}),
        createOrReplaceWorldbook: () => {
          throw Object.assign(new TypeError('owner failure'), {
            code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner', ...marker,
          });
        },
      });
      return runPromise(owner.replaceWorldbook('Current', null, [])).catch((cause: unknown) => cause);
    };
    const evidence = async (marker: object) => failureEvidence({ error: await refuse(marker) });
    expect((await evidence({ conflictOrigin: 'settings-save-pending', conflictCheckpoint: 'settings-admission' })).wire.conflict)
      .toEqual({ status: 'recorded', origin: 'settings-save-pending', checkpoint: 'settings-admission' });
    // An owner released before refusals named a guard, or naming Tavern content in its place, gets none.
    for (const marker of [
      {},
      { conflictOrigin: 'settings-save-pending' },
      { conflictOrigin: 'Private Character', conflictCheckpoint: 'settings-admission' },
      { conflictOrigin: 'settings-save-pending', conflictCheckpoint: 'Private Worldbook' },
    ]) {
      const { diagnostics, wire } = await evidence(marker);
      expect(diagnostics.conflict).toBeUndefined();
      expect(wire.conflict).toBeUndefined();
    }
    // A later owner's guard is held but not in this protocol version.
    const { diagnostics, wire } = await evidence({ conflictOrigin: 'future-origin', conflictCheckpoint: 'settings-admission' });
    expect(diagnostics.conflict).toEqual({ status: 'recorded', origin: 'future-origin', checkpoint: 'settings-admission' });
    expect(wire.conflict).toEqual({ status: 'omitted', reason: 'schema-invalid', issueCount: 1 });
  });

  it.each([
    ['not submitted', { code: 'DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED', owner: 'daoyuan-workshop-tavern-owner' }, { submission: 'not-submitted' }],
    ['a changed target', { code: 'DAOYUAN_WORKSHOP_MUTATION_CONFLICT', owner: 'daoyuan-workshop-tavern-owner' }, 'conflict'],
    ['an unclassified failure', {}, { submission: 'unknown' }],
  ] as const)('classifies an owner replacement failure as %s', async (_label, marker, expected) => {
    const failure = Object.assign(new TypeError('owner failure'), marker);
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({}),
      createOrReplaceWorldbook: () => { throw failure; },
    });
    const error: unknown = await runPromise(adapter.replaceWorldbook('Current', null, [])).catch((cause: unknown) => cause);
    if (expected === 'conflict') expect(error).toBeInstanceOf(WorkshopTavernMutationConflictError);
    else expect(error).toMatchObject({ diagnostic: { stage: 'apply-write', field: 'worldbook-entry' }, ...expected });
  });

  it('derives Worldbook projection and raw state from one host snapshot', async () => {
    const readSnapshot = vi.fn(() => ({
      status: 'present',
      raw: { revision: 1 },
      entries: [rawWorldbookEntry()],
    }));
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [rawWorldbookEntry()] }),
      getWorldbook: () => {
        throw new TypeError('separate projection read is forbidden');
      },
      readWorkshopWorldbookSnapshot: readSnapshot,
    });

    await expect(runPromise(adapter.readWorldbook('Current'))).resolves.toMatchObject({
      name: 'Current',
      entries: [{ uid: 0 }],
    });
    expect(readSnapshot).toHaveBeenCalledOnce();
  });

  it('reports a safe field for an unsupported raw Regex placement', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture([{
        id: 'legacy-id',
        scriptName: CLAIMED_REGEX_NAME,
        placement: [99],
      }]),
    });

    await expect(readRegexes(adapter)).rejects.toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.placement',
      },
      input: { regex: { id: 'legacy-id', scriptName: CLAIMED_REGEX_NAME, placement: [99] } },
    });
  });

  it.each([
    ['position type', { position: { role: 'system', depth: 4, order: 100 } }],
    ['at_depth depth', { position: { type: 'at_depth', role: 'system', order: 100 } }],
    ['probability', { probability: undefined }],
    ['recursion switch of the wrong type', {
      recursion: { prevent_incoming: false, prevent_outgoing: 'yes', delay_until: null },
    }],
    ['null order', { position: { type: 'at_depth', role: 'system', depth: 4, order: null } }],
  ])('keeps an entry with no equivalent %s incompatible', async (_field, overrides) => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry(overrides)],
    }));

    // A strict read is for content Workshop owns, so it never reads as a third party's.
    await expect(runPromise(adapter.readWorldbook('Current'))).rejects.toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry',
        reason: 'source-worldbook-ledger-mismatch',
      },
    });
    await expect(runPromise(adapter.readWorldbook('Current', { skipUnusableEntries: true })))
      .resolves.toMatchObject({ entries: [], unusableItems: [{ position: 1, id: 0 }] });
  });

  it.each([
    ['a reserved control name', { name: WORKSHOP_TAVERN_BINDING_ENTRY_NAME }],
    ['Workshop metadata', { extra: { [WORKSHOP_TAVERN_EXTRA_KEY]: {} } }],
    ['a managed marker name', { name: CLAIMED_REGEX_NAME }],
  ])('never skips an unusable entry claiming %s', async (_claim, claim) => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({ ...claim, position: { role: 'system', depth: 4, order: 100 } })],
    }));

    await expect(runPromise(adapter.readWorldbook('Current', { skipUnusableEntries: true })))
      .rejects.toBeInstanceOf(WorkshopTavernAdapterError);
  });

  it('bounds a skipped entry name and removes control characters', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({ name: `A\u0000${'x'.repeat(200)}`, content: 1 })],
    }));

    const { unusableItems } = await runPromise(adapter.readWorldbook('Current', { skipUnusableEntries: true }));

    expect(unusableItems[0]?.name).toBe(`A ${'x'.repeat(78)}`);
  });

  it('skips third-party character Regex while keeping every raw item for the write base', async () => {
    const unusable = [
      { ...rawRegex(), id: 'bad-placement', scriptName: 'Bad placement', placement: [4] },
      { ...rawRegex(), id: undefined, scriptName: 'No ID' },
      { ...rawRegex(), id: 'bad-trim', scriptName: 'Bad trim', trimStrings: 'x' },
      { ...rawRegex(), id: 'surrogate', scriptName: 'Surrogate', findRegex: '\ud83d' },
      'not a Regex',
    ];
    const healthy = rawRegex();
    const raw = [unusable[0], healthy, ...unusable.slice(1)];
    const mutate = vi.fn();
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopCharacterRegexes: () => characterRegexCapture(raw),
      mutateWorkshopCharacterRegexes: mutate,
    });

    const capture = await runPromise(adapter.captureCharacterRegexes());

    expect(capture.regexes.map(({ id }) => id)).toEqual([healthy.id]);
    expect(capture.rawRegexes).toEqual(raw);
    // Each is named by its host position and identity, never its body.
    expect(capture.unusableItems).toEqual([
      { position: 1, id: 'bad-placement', name: 'Bad placement', enabled: true },
      { position: 3, id: null, name: 'No ID', enabled: true },
      { position: 4, id: 'bad-trim', name: 'Bad trim', enabled: true },
      { position: 5, id: 'surrogate', name: 'Surrogate', enabled: true },
      { position: 6, id: null, name: null, enabled: null },
    ]);

    // The raw item of an observed Regex is found past a skipped one before it.
    await runPromise(adapter.mutateCharacterRegexes({
      capture,
      removals: [{ expected: capture.regexes[0]! }],
      updates: [],
      managedOrderIds: [],
    }));
    expect(mutate.mock.calls[0]?.[0]).toMatchObject({
      expectedRawRegexes: raw,
      removals: [{ id: healthy.id, expected: healthy }],
    });
  });

  it.each(['global', 'preset'] as const)('keeps usable %s Regex beside a malformed one', async (scope) => {
    const raw = [{ ...rawRegex(), placement: [4] }, rawRegex(), 'not a Regex'];
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getWorkshopGlobalRegexes: () => raw,
      getWorkshopPresetRegexes: () => raw,
    });

    const collection = await runPromise(scope === 'global' ? adapter.readGlobalRegexes() : adapter.readPresetRegexes());

    // The same rule as character Regex: usable items are read, the rest named by position.
    // A usable item becomes its locator, never its body.
    expect(collection.locators).toEqual([
      { scope, position: 2, id: rawRegex().id, name: rawRegex().scriptName, enabled: true },
    ]);
    expect(collection.unusableItems).toEqual([
      { position: 1, id: rawRegex().id, name: rawRegex().scriptName, enabled: true },
      { position: 3, id: null, name: null, enabled: null },
    ]);
  });

  it.each(['global', 'preset'] as const)(
    'skips a malformed %s Regex even when it carries a Workshop marker', async (scope) => {
      const raw = [{ ...rawRegex(), id: 'marked', scriptName: CLAIMED_REGEX_NAME, findRegex: 42 }, rawRegex()];
      const adapter = createSillyTavernWorkshopAdapter({
        ...createHost({ Current: [] }),
        getWorkshopGlobalRegexes: () => raw,
        getWorkshopPresetRegexes: () => raw,
      });

      const collection = await runPromise(scope === 'global' ? adapter.readGlobalRegexes() : adapter.readPresetRegexes());

      // Workshop installs no global or preset Regex, so the marker claims nothing there.
      expect(collection.locators.map(({ id }) => id)).toEqual([rawRegex().id]);
      expect(collection.unusableItems).toEqual([
        { position: 1, id: 'marked', name: CLAIMED_REGEX_NAME.slice(0, 80), enabled: true },
      ]);
    },
  );

  it.each(['character', 'global', 'preset'] as const)(
    'reads a %s Regex switch the way SillyTavern does', async (scope) => {
      const switches = [0, 1, '', 'false', null, undefined, {}];
      const raw = switches.map((disabled, index) => ({ ...rawRegex(), id: `switch-${index}`, disabled }));
      const adapter = createSillyTavernWorkshopAdapter({
        ...createHost({ Current: [] }),
        captureWorkshopCharacterRegexes: () => characterRegexCapture(raw),
        getWorkshopGlobalRegexes: () => raw,
        getWorkshopPresetRegexes: () => raw,
      });
      const observed = scope === 'character'
        ? await readRegexes(adapter)
        : (await runPromise(scope === 'global' ? adapter.readGlobalRegexes() : adapter.readPresetRegexes())).locators;

      // Its engine skips a script whose `disabled` is truthy.
      expect(observed.map(({ enabled }) => enabled)).toEqual(switches.map((disabled) => !disabled));
    },
  );

  it('classifies a malformed bridge response apart from stored content', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      readWorkshopWorldbookSnapshot: () => ({ status: 'present' }),
      captureWorkshopCharacterRegexes: () => ({ target: null, rawRegexes: [] }),
    });

    await expect(runPromise(adapter.readWorldbook('Current', { skipUnusableEntries: true }))).rejects.toMatchObject({
      diagnostic: { reason: 'worldbook-response-invalid' },
    });
    await expect(runPromise(adapter.captureCharacterRegexes())).rejects.toMatchObject({
      diagnostic: { reason: 'character-response-invalid' },
    });
  });

  it('captures a primary book whose raw text the snapshot cannot carry', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      readWorkshopWorldbookSnapshot: () => ({
        status: 'present',
        raw: { entries: { 0: { comment: '\ud83d' } } },
        entries: [rawWorldbookEntry(), rawWorldbookEntry({ uid: 1, name: 'Surrogate', content: '\ud83d' })],
      }),
    });

    const projection = await runPromise(adapter.readWorldbook('Current', { skipUnusableEntries: true }));

    expect(projection.entries.map(({ uid }) => uid)).toEqual([0]);
    expect(projection.unusableItems).toEqual([{ position: 2, id: 1, name: 'Surrogate', enabled: true }]);
    await expect(runPromise(adapter.readWorldbook('Current'))).rejects.toBeInstanceOf(Error);
  });

  it('observes finite Worldbook values and normalizes non-finite host numbers', async () => {
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({
        strategy: {
          type: 'selective',
          keys: [],
          keys_secondary: { keys: [] },
          scan_depth: Number.NaN,
        },
        position: {
          type: 'at_depth',
          role: 'system',
          depth: -1.5,
          order: 10.25,
        },
        probability: Number.POSITIVE_INFINITY,
        effect: {
          sticky: Number.POSITIVE_INFINITY,
          cooldown: 1.5,
          delay: null,
        },
      })],
    }));

    await expect(runPromise(adapter.readWorldbook('Current'))).resolves.toMatchObject({
      entries: [{
        strategy: { scanDepth: 'same_as_global' },
        position: { depth: -1.5, order: 10.25 },
        probability: 100,
        effect: { sticky: null, cooldown: 1.5, delay: null },
      }],
    });
  });

  it('reports only safe stage and field metadata for strict projection failures', async () => {
    const privateName = 'worldbook-name-test-sentinel';
    const privateContent = 'worldbook-content-test-sentinel';
    const adapter = createSillyTavernWorkshopAdapter(createHost({
      Current: [rawWorldbookEntry({
        name: privateName,
        content: privateContent,
        strategy: {
          type: 'selective',
          keys: [],
          keys_secondary: {
            logic: 'unsupported',
            keys: [],
          },
          scan_depth: 'same_as_global',
        },
      })],
    }));

    const error = await runPromise(adapter.readWorldbook('Current')).catch(
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(WorkshopTavernAdapterError);
    expect(error).toMatchObject({
      diagnostic: {
        stage: 'content-projection',
        field: 'worldbook-entry.strategy.keys-secondary.logic',
      },
    });
    expect((error as Error).message).toBe(
      'Workshop Tavern host data is incompatible',
    );
    expect(JSON.stringify((error as WorkshopTavernAdapterError).diagnostic)).not.toContain(privateName);
    expect(JSON.stringify((error as WorkshopTavernAdapterError).diagnostic)).not.toContain(privateContent);
  });

  it.each(['global', 'preset'] as const)('reads and normalizes the %s owner Regex source', async (scope) => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      getWorkshopGlobalRegexes: () => [{ ...rawRegex(), scriptName: 'global' }],
      getWorkshopPresetRegexes: () => [{ ...rawRegex(), scriptName: 'preset' }],
    });
    const collection = scope === 'global'
      ? await runPromise(adapter.readGlobalRegexes())
      : await runPromise(adapter.readPresetRegexes());

    // Each item is validated as the read model would, then named by its locator alone.
    expect(collection).toEqual({ unusableItems: [], locators: [
      { scope, position: 1, id: rawRegex().id, name: scope, enabled: true },
    ] });
  });

  it('captures Regex execution when optional metadata APIs are absent', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopRegexExecution: () => ({
        extensionEnabled: true,
        characterAllowed: false,
        activePreset: { apiId: 'textgenerationwebui', name: 'Current preset', allowed: true },
      }),
    });

    await expect(runPromise(adapter.readEnvironment())).resolves.toEqual({
      coverage: {
        runtime: false,
        extensions: false,
        regexExecution: true,
        scriptExecution: false,
      },
      environment: {
        runtime: null,
        extensions: [],
        regexExecution: {
          extensionEnabled: true,
          characterAllowed: false,
          activePreset: { apiId: 'textgenerationwebui', name: 'Current preset', allowed: true },
        },
        scriptExecution: null,
      },
    });
  });

  it('keeps a failed Regex execution probe unknown', async () => {
    const adapter = createSillyTavernWorkshopAdapter({
      ...createHost({ Current: [] }),
      captureWorkshopRegexExecution: () => Promise.reject(
        new Error('fixture Regex execution failure'),
      ),
    });

    await expect(runPromise(adapter.readEnvironment())).resolves.toEqual({
      coverage: {
        runtime: false,
        extensions: false,
        regexExecution: false,
        scriptExecution: false,
      },
      environment: {
        runtime: null,
        extensions: [],
        regexExecution: null,
        scriptExecution: null,
      },
    });
  });

});
