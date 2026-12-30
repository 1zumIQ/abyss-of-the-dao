import { CardOriginalsLoadError } from '@daoyuan/card-data/card-originals';
import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { builtinDlcs, cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  workshopTavernHostMessageCodec,
  type WorkshopTavernFrameMessage,
  type WorkshopTavernHostMessage,
  type WorkshopTavernInstallationInspectionV1,
} from '@daoyuan/domain/tavern';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopTavernAdapter,
  WorkshopTavernAdapterEffect,
  WorkshopTavernCharacterBindings,
  WorkshopTavernCharacterRegexCapture,
  WorkshopTavernCharacterScriptCapture,
  WorkshopTavernInstallationScan,
  WorkshopTavernOwnershipScan,
  WorkshopTavernWorldbookProjection,
} from '../../adapters';
import type { WorkshopTavernCharacterLinks } from '../../shared/read-bridge';
import { createSillyTavernWorkshopAdapter, WorkshopTavernMutationConflictError } from '../../adapters';
import {
  WORKSHOP_TAVERN_BINDING_ENTRY_NAME,
  WORKSHOP_TAVERN_LEDGER_ENTRY_NAME,
  createWorkshopTavernControlEntry,
  workshopTavernWorldbookName,
  type WorkshopTavernHostWorldbookEntry,
} from '../../domain';
import { WorkshopTavernController } from '../controller';
import { WorkshopTavernHostError } from '../../host-operations/errors';
import type { HostFailureReport } from '../../host-operations/report';
import { createWorkshopTavernOwnerBridge } from '../../entrypoint/owner-bridge';
import { createOwnerHost, jsonResponse, type HostResponse } from '../../entrypoint/__fixtures__/owner-host';

import { readWorkshopTavernRuntimeContent } from '../inventory';
import { inspectCurrentCardOwnership } from './classify';
import * as Effect from 'effect/Effect';
import { fromAsync } from '../../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const ids = {
  a: '123e4567-e89b-42d3-a456-426614174001',
  b: '123e4567-e89b-42d3-a456-426614174002',
  c: '123e4567-e89b-42d3-a456-426614174003',
  d: '123e4567-e89b-42d3-a456-426614174004',
  e: '123e4567-e89b-42d3-a456-426614174005',
} as const;
const names = Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, workshopTavernWorldbookName(id)])) as
  Record<keyof typeof ids, string>;

function binding(installationId: string, characterId: string): WorkshopTavernHostWorldbookEntry {
  return createWorkshopTavernControlEntry('binding', 0, {
    kind: 'character-binding',
    installationId,
    characterId,
  });
}

type LedgerPackages = Extract<Parameters<typeof createWorkshopTavernControlEntry>[2], { packages: unknown }>['packages'];

function ledger(installationId: string, entries: LedgerPackages[number]['entries'] = []): WorkshopTavernHostWorldbookEntry {
  return createWorkshopTavernControlEntry('ledger', 1, {
    kind: 'installation-ledger',
    installationId,
    revision: 1,
    registry: { trustDomain: 'preview', generation: '1', indexSha256: 'c'.repeat(64) },
    planHash: 'd'.repeat(64),
    packages: [{
      packageId: 'mod:publisher.example',
      displayName: 'Example',
      installationOwnership: 'manual',
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      releaseDocumentSha256: 'b'.repeat(64),
      entries,
    }],
    replacements: [],
  });
}

function userEntry(uid: number, content: string): WorkshopTavernHostWorldbookEntry {
  return { ...ledger(ids.a), uid, name: `User entry ${uid}`, content, extra: undefined } as never;
}

/** The fixture's raw book: entries keyed by uid, named in `comment` as SillyTavern stores them. */
function rawFingerprint(entries: readonly WorkshopTavernHostWorldbookEntry[]): string {
  return canonicalizeJson({
    entries: Object.fromEntries(entries.map((entry) => [String(entry.uid), { comment: entry.name, content: entry.content }])),
  });
}

function controlsOf(entries: readonly WorkshopTavernHostWorldbookEntry[]) {
  return entries.flatMap((entry) => {
    const kind = entry.name === WORKSHOP_TAVERN_BINDING_ENTRY_NAME
      ? 'binding' as const
      : entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? 'ledger' as const : null;
    return kind === null ? [] : [{ kind, status: 'valid' as const, entry: structuredClone(entry) }];
  });
}

function regexCapture(avatar: string, regexes: readonly Readonly<{ id: string }>[]) {
  return {
    target: { avatar, sessionIndex: 0 }, regexes, rawRegexes: regexes, unusableItems: [],
    byId: new Map(regexes.map((regex) => [regex.id, { regex, raw: regex }])),
  } as unknown as WorkshopTavernCharacterRegexCapture;
}

function scriptCapture(avatar: string, scripts: readonly Readonly<{ id: string }>[]) {
  return {
    target: { avatar, sessionIndex: 0 }, rawTrees: scripts, unusableItems: [],
    trees: scripts.map((script) => ({ kind: 'script', script })), synchronized: true, activationSafe: true,
    hostScriptIds: [], hostScriptIdsComplete: true,
  } as unknown as WorkshopTavernCharacterScriptCapture;
}

/** A Tavern host holding Workshop books, the current card's links and other cards' saved links. */
class MaintenanceAdapter implements WorkshopTavernAdapter {
  characterId = 'alice.png';
  bindings: WorkshopTavernCharacterBindings = { primary: null, additional: [] };
  books = new Map<string, WorkshopTavernHostWorldbookEntry[]>();
  unreadable = new Set<string>();
  /** Other cards: avatar → display name and saved Workshop links. */
  cards = new Map<string, Readonly<{ name: string; links: string[] }>>([['bob.png', { name: 'Bob', links: [] }]]);
  installationMaintenance = { characterLinks: true, detachWorldbookBinding: true, deleteWorldbook: true };
  installationGlobalReset = false;
  globalResetPlanHash = 'f'.repeat(64);
  globalResetSummary = { characters: 2, worldbooks: 1, regexes: 2, scripts: 1, unrecognized: 1, retained: 1, failures: 0 } as const;
  readonly calls: string[] = [];
  checkWorldbookCache?: WorkshopTavernAdapter['checkWorldbookCache'];
  onWrite: ((call: string) => Promise<void> | void) | null = null;
  failRebind = false;
  ignoreRebind = false;
  detachDropsLedger = false;

  /** Reads a capture through instead of this fixture, such as a real owner. */
  readScope: WorkshopTavernAdapter['createReadScope'] | null = null;

  createReadScope(options?: Parameters<WorkshopTavernAdapter['createReadScope']>[0]) {
    return this.readScope?.(options) ?? this;
  }

  close() {}

  prepareGlobalReset() {
    return fromAsync(async () => {
      if (!this.installationGlobalReset) throw new Error('Global reset is unavailable in this fixture');
      return { planHash: this.globalResetPlanHash, summary: this.globalResetSummary };
    });
  }

  applyGlobalReset() {
    return fromAsync(async () => {
      if (!this.installationGlobalReset) throw new Error('Global reset is unavailable in this fixture');
      this.calls.push('global-reset');
    });
  }

  getCurrentCharacterId() {
    return fromAsync(async () => {
      return this.characterId;
    });
  }

  scanOwnership(): WorkshopTavernAdapterEffect<WorkshopTavernOwnershipScan> {
    return fromAsync(async () => {
      return {
        characterId: this.characterId,
        cardName: 'Alice',
        bindings: structuredClone(this.bindings),
        worldbookNames: [...this.books.keys()],
        ownershipWorldbooks: [...this.books]
          .filter(([name]) => !this.unreadable.has(name))
          .map(([name, entries]) => ({ name, controls: controlsOf(entries) })),
      };
    });
  }

  scanInstallations(): WorkshopTavernAdapterEffect<WorkshopTavernInstallationScan> {
    return fromAsync(async () => {
      return {
        characterId: this.characterId,
        cardName: 'Alice',
        bindings: structuredClone(this.bindings),
        workshopWorldbookNames: [...this.books.keys()],
        books: [...this.books].map(([name, entries]) => (this.unreadable.has(name)
          ? {
              name,
              status: 'unreadable' as const,
              diagnostic: {
                stage: 'ownership-scan' as const,
                field: 'worldbook-control-entry' as const,
                reason: 'host-operation-timeout' as const,
              },
            }
          : {
              name,
              status: 'read' as const,
              controls: controlsOf(entries),
            })),
        omittedBookCount: 0,
      };
    });
  }

  describeCharacterLinks(characterIds: readonly string[]): WorkshopTavernAdapterEffect<WorkshopTavernCharacterLinks> {
    return fromAsync(async () => {
      const key = (avatar: string) => avatar.replace(/\.[^/.]+$/u, '');
      const linked = [...this.cards].filter(([, card]) => card.links.length > 0);
      return {
        cards: [
          ...linked.map(([avatar, card]) => ({
            characterKey: key(avatar), characterId: avatar, displayName: card.name, worldbookNames: [...card.links],
          })),
          ...characterIds.filter((id) => !linked.some(([avatar]) => avatar === id)).map((id) => ({
            characterKey: key(id),
            characterId: this.cards.has(id) ? id : null,
            displayName: this.cards.get(id)?.name ?? null,
            worldbookNames: [],
          })),
        ],
        complete: true,
      };
    });
  }

  readWorldbook(name: string, options?: Readonly<{ fingerprintOnly?: boolean }>): WorkshopTavernAdapterEffect<WorkshopTavernWorldbookProjection> {
    return fromAsync(async () => {
      // Repairs never depend on the content projection.
      if (options?.fingerprintOnly === undefined) throw new Error('Maintenance read a projected Worldbook');
      const entries = this.books.get(name);
      if (entries === undefined) throw new Error('Fixture Worldbook is unavailable');
      return { name, entries: structuredClone(entries), rawFingerprint: rawFingerprint(entries), unusableItems: [] };
    });
  }

  /** Removes only the Binding entries, as the owner does on the raw book. */
  detachWorldbookBinding(name: string, expected: WorkshopTavernWorldbookProjection) {
    return fromAsync(async () => {
      this.calls.push(`detach:${name}`);
      await this.onWrite?.(`detach:${name}`);
      const entries = this.books.get(name);
      if (entries === undefined || rawFingerprint(entries) !== expected.rawFingerprint) {
        throw new WorkshopTavernMutationConflictError();
      }
      this.books.set(name, entries.filter((entry) => (
        entry.name !== WORKSHOP_TAVERN_BINDING_ENTRY_NAME
        && !(this.detachDropsLedger && entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME)
      )));
      return 'submitted' as const;
    });
  }

  rawFingerprintOf(name: string): string | undefined {
    const entries = this.books.get(name);
    return entries === undefined ? undefined : rawFingerprint(entries);
  }

  rebindCurrentCharacter(
    expectedCharacterId: string,
    expectedBindings: WorkshopTavernCharacterBindings,
    targetBindings: WorkshopTavernCharacterBindings,
  ) {
    return fromAsync(async () => {
      this.calls.push('rebind');
      await this.onWrite?.('rebind');
      if (this.failRebind) throw new Error('fixture rebind failure');
      if (
        expectedCharacterId !== this.characterId
        || JSON.stringify(expectedBindings) !== JSON.stringify(this.bindings)
      ) throw new WorkshopTavernMutationConflictError();
      if (!this.ignoreRebind) this.bindings = structuredClone(targetBindings);
    });
  }

  deleteWorldbook(name: string, expected: WorkshopTavernWorldbookProjection) {
    return fromAsync(async () => {
      this.calls.push(`delete:${name}`);
      await this.onWrite?.(`delete:${name}`);
      if (this.rawFingerprintOf(name) !== expected.rawFingerprint) {
        throw new WorkshopTavernMutationConflictError();
      }
      this.books.delete(name);
    });
  }

  // Installation maintenance uses only the read and mutation methods above.
  replaceWorldbook(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
  captureCharacterRegexes(): ReturnType<WorkshopTavernAdapter['captureCharacterRegexes']> {
    return Effect.sync(() => regexCapture(this.characterId, []));
  }
  captureCharacterScripts(): ReturnType<WorkshopTavernAdapter['captureCharacterScripts']> {
    return Effect.sync(() => scriptCapture(this.characterId, []));
  }
  readGlobalRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
  readPresetRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
  readEnvironment(): Effect.Effect<never> {
    return Effect.die(new Error('unused'));
  }
  mutateCharacterRegexes(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
  mutateCharacterScripts(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
  setWorldbookEntriesEnabled(): WorkshopTavernAdapterEffect<never> {
    return fromAsync(async () => {
   throw new Error('unused'); 
    });
  }
}

type FrameBody = WorkshopTavernFrameMessage extends infer Message
  ? Message extends WorkshopTavernFrameMessage
    ? Omit<Message, 'source' | 'channelId' | 'sessionNonce'>
    : never
  : never;

function frame() {
  return { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce } as const;
}

async function connect(
  adapter: WorkshopTavernAdapter,
  timers?: TimerPort,
  options: Partial<ConstructorParameters<typeof WorkshopTavernController>[0]> = {},
) {
  let next = 0;
  const controller = new WorkshopTavernController({
    adapter,
    artifactVerifier: { verify: () => fromAsync(async () => { throw new Error('unused'); }) },
    channelId,
    sessionNonce,
    releaseId: 'local-test',
    generation: 1,
    ...(timers === undefined ? {} : { timers }),
    createOpaqueId: () => `opaque_${String(++next).padStart(8, '0')}`,
    ...options,
  });
  const emitted: WorkshopTavernHostMessage[] = [];
  const emit = (message: WorkshopTavernHostMessage) => {
    emitted.push(workshopTavernHostMessageCodec.decode(workshopTavernHostMessageCodec.encode(message)).data);
  };
  const send = async (message: FrameBody) => {
    await controller.handle({ ...frame(), ...message } as WorkshopTavernFrameMessage, emit);
    return emitted.at(-1)!;
  };
  const ready = await send({ type: 'handshake', actionId: 'connect_0123456789', capabilities: { pageOwnedChrome: true } });
  expect(ready).toMatchObject({ type: 'ready', capabilities: { installationMaintenance: true } });
  const inspect = async (actionId = 'action_inspect_0001') => {
    const message = await send({ type: 'inspect-installations', actionId });
    if (message.type !== 'installations') throw new TypeError(`Expected installations, got ${JSON.stringify(message)}`);
    return message.inspection;
  };
  function apply(prepared: { previewId: string; planHash: string }, actionId: string) {
    return send({ type: 'apply-maintenance', actionId, previewId: prepared.previewId, planHash: prepared.planHash });
  }
  return { controller, emitted, emit, send, inspect, apply };
}

it('offers reviewed primary switches without a manual installation and keeps unreadable sources optional', async () => {
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.7.1' });
  adapter.describeCharacterLinks = () => Effect.succeed({ cards: [], complete: true, migrationCards: [
    { characterId: 'bob.png', primary: 'Bob', coreVersion: '5.6.0' },
    { characterId: 'carol.png', primary: 'Missing', coreVersion: '5.6.0' },
  ] });
  const originalRead = adapter.readWorldbook.bind(adapter);
  adapter.readWorldbook = name => name !== 'Bob' ? originalRead(name) : Effect.succeed({
    name, unusableItems: [{ position: 5, id: 295, name: 'Unreadable twin', enabled: true }], entries: [
      { ...binding(ids.a, 'bob.png'), uid: 302, name: '势力详情：桃花宗', enabled: false },
      { ...binding(ids.a, 'bob.png'), uid: 293, name: '人物详情：桃幽\nLocal note', enabled: true },
      { ...binding(ids.a, 'bob.png'), uid: 294, name: 'Unrelated', enabled: true },
      { ...binding(ids.a, 'bob.png'), uid: 295, name: '人物详情：桃夭诺', enabled: true },
    ],
  });
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const inspection = await (await connect(adapter)).inspect();
  expect(consoleWarn).toHaveBeenCalledOnce();
  expect(inspection.switchSources).toMatchObject([{ recordHandle: null, switches: [
    { entryId: 'daoyuan.character.桃幽', enabled: true },
    { entryId: 'daoyuan.worldbook.势力详情_桃花宗', enabled: false },
  ] }]);
  expect(adapter.calls).toEqual([]);
});

it('resets a current-card Workshop book without a Ledger or Registry manifest', async () => {
  const adapter = new MaintenanceAdapter();
  adapter.books.set(names.a, [binding(ids.a, 'alice.png')]);
  adapter.bindings = { primary: null, additional: [names.a] };
  const harness = await connect(adapter);
  const current = await harness.inspect('action_reset_inspect');
  const prepared = await harness.send({
    type: 'prepare-reset',
    actionId: 'action_reset_prepare',
    inspectionId: current.inspectionId,
  });
  expect(prepared.type).toBe('reset-prepared');
  if (prepared.type !== 'reset-prepared') return;
  expect(prepared.summary.worldbooks).toBe(1);
  const result = await harness.apply(prepared, 'action_reset_apply');
  expect(result.type).toBe('maintenance-result');
  expect(adapter.books.has(names.a)).toBe(false);
  expect(adapter.bindings.additional).toEqual([]);
  expect(adapter.calls).toEqual(['rebind', `delete:${names.a}`]);
});

it('resets a current-card Workshop book with a damaged Ledger', async () => {
  const adapter = new MaintenanceAdapter();
  adapter.books.set(names.a, [binding(ids.a, 'alice.png'), { ...ledger(ids.a), extra: undefined } as never]);
  const read = adapter.readWorldbook.bind(adapter);
  adapter.readWorldbook = (name, options) => options?.fingerprintOnly
    ? read(name, options) : Effect.fail(new Error('Unrepresentable Workshop entry'));
  adapter.bindings = { primary: null, additional: [names.a] };
  const harness = await connect(adapter);
  const current = await harness.inspect('action_damaged_ledger_inspect');
  const prepared = await harness.send({
    type: 'prepare-reset',
    actionId: 'action_damaged_ledger_prepare',
    inspectionId: current.inspectionId,
  });
  expect(prepared.type).toBe('reset-prepared');
  if (prepared.type !== 'reset-prepared') return;
  expect(prepared.summary.worldbooks).toBe(1);
  const result = await harness.apply(prepared, 'action_damaged_ledger_apply');
  expect(result.type).toBe('maintenance-result');
  expect(adapter.books.has(names.a)).toBe(false);
  expect(adapter.bindings.additional).toEqual([]);
  expect(adapter.calls).toEqual(['rebind', `delete:${names.a}`]);
});

/** Alice's claimed, linked book installs one Regex and one script; she also has one of each of her own. */
function installedCard() {
  const adapter = new MaintenanceAdapter();
  const installed = { regex: '11111111-2222-4333-8444-555555555555', script: '0b9cf35f-0a1e-4bb4-9e2d-1f6d1c2c7f4a' };
  const own = { regex: '21111111-2222-4333-8444-555555555555', script: '1b9cf35f-0a1e-4bb4-9e2d-1f6d1c2c7f4a' };
  let regexes = [installed.regex, own.regex].map((id) => ({ id, scriptName: id === own.regex ? 'Mine' : '[MOD][One][1.0.0][mod:pub.one#0123456789abcdef][entry_one]', enabled: true }));
  let scripts = [installed.script, own.script].map((id) => ({ id, name: 'Script', content: 'start()', enabled: true }));
  adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a, [
    { entryId: 'regex-entry', kind: 'regex', regexId: installed.regex },
    { entryId: 'script-entry', kind: 'script', scriptId: installed.script },
  ])]);
  adapter.bindings = { primary: null, additional: [names.a] };
  Object.assign(adapter, {
    captureCharacterRegexes: () => Effect.sync(() => regexCapture(adapter.characterId, regexes)),
    captureCharacterScripts: () => Effect.sync(() => scriptCapture(adapter.characterId, scripts)),
    mutateCharacterRegexes: ({ removals }: { removals: { expected: { id: string } }[] }) => Effect.sync(() => {
      regexes = regexes.filter(({ id }) => !removals.some(({ expected }) => expected.id === id));
    }),
    mutateCharacterScripts: ({ removals }: { removals: string[] }) => Effect.sync(() => {
      scripts = scripts.filter(({ id }) => !removals.includes(id));
    }),
  });
  return { adapter, own, extensions: () => ({ regexes: regexes.map(({ id }) => id), scripts: scripts.map(({ id }) => id) }) };
}

it('names what a reset cannot read or restore, reports each cause and still removes the rest', async () => {
  const { adapter, own, extensions } = installedCard();
  const unreadable = new WorkshopTavernHostError('host-request-failed', 'Scripts are unreadable');
  adapter.captureCharacterScripts = () => Effect.fail(unreadable);
  const core = await loadVerifiedCardCoreSnapshot('5.7.1');
  const offline = new CardOriginalsLoadError('timeout', 'Originals are unreachable');
  const reports: HostFailureReport[] = [];
  const harness = await connect(adapter, undefined, {
    reporter: (report) => { reports.push(report); },
    coreCardSource: { resolve: () => Effect.succeed({ ...core.card, originals: { status: 'unavailable', error: offline } }) },
  });
  const current = await harness.inspect('action_degraded_reset_inspect');
  const prepared = await harness.send({
    type: 'prepare-reset', actionId: 'action_degraded_reset_prepare', inspectionId: current.inspectionId,
    manifest: core.published.data,
  });
  expect(prepared).toMatchObject({
    type: 'reset-prepared',
    summary: {
      coreRestoreAvailable: false,
      gaps: ['originals-unavailable', 'primary-worldbook-unavailable', 'scripts-unreadable'],
      exclusiveRegexes: 1, exclusiveScripts: 0,
    },
  });
  expect(reports.map(({ error, reason, traceId }) => ({ error, reason, traceId }))).toEqual([
    { error: unreadable, reason: 'host-request-failed', traceId: 'action_degraded_reset_prepare' },
    { error: offline, reason: 'timeout', traceId: 'action_degraded_reset_prepare' },
  ]);
  if (prepared.type !== 'reset-prepared') return;
  await harness.apply(prepared, 'action_degraded_reset_apply');
  expect(extensions().regexes).toEqual([own.regex]);
});

it.each([
  ['deletes', 'no other card links it', () => {}, false],
  ['keeps', 'one other card links it', (adapter: MaintenanceAdapter) => { adapter.cards.set('bob.png', { name: 'Bob', links: [names.a] }); }, true],
  ['keeps', 'other cards\' links are unknown', (adapter: MaintenanceAdapter) => {
    adapter.describeCharacterLinks = () => Effect.fail(new Error('Settings read failed'));
  }, true],
] as const)('reset %s a claimed book when %s, and takes it off this card either way', async (_verb, _reason, arrange, kept) => {
  const { adapter, own, extensions } = installedCard();
  arrange(adapter);
  const harness = await connect(adapter);
  const current = await harness.inspect('action_shared_reset_inspect');
  const prepared = await harness.send({ type: 'prepare-reset', actionId: 'action_shared_reset_prepare', inspectionId: current.inspectionId });
  if (prepared.type !== 'reset-prepared') throw new TypeError(`Unexpected ${JSON.stringify(prepared)}`);
  // The page names the kept books: this card's inspected books that the plan does not list.
  expect(prepared.summary).toMatchObject({ worldbookNames: kept ? [] : [names.a], exclusiveRegexes: 1, exclusiveScripts: 1 });
  expect(extensions().regexes).toHaveLength(2);

  const result = await harness.apply(prepared, 'action_shared_reset_apply');
  if (result.type !== 'maintenance-result') throw new TypeError(`Unexpected ${JSON.stringify(result)}`);
  expect(result.inspection.records.map(({ worldbookName }) => worldbookName)).toEqual(kept ? [names.a] : []);
  expect(adapter.books.has(names.a)).toBe(kept);
  expect(adapter.bindings).toEqual({ primary: null, additional: [] });
  expect(extensions()).toEqual({ regexes: [own.regex], scripts: [own.script] });
  // A kept book gives up only its claim: the Ledger stays, and the card's runtime reads again.
  if (kept) expect(adapter.books.get(names.a)?.map(({ name }) => name)).toEqual([WORKSHOP_TAVERN_LEDGER_ENTRY_NAME]);
  expect(result.inspection.currentCard).toMatchObject({ ownershipBlocked: false, managedHandle: null });
  expect(await runPromise(readWorkshopTavernRuntimeContent(adapter))).toMatchObject({ entities: [], worldbookNames: [] });
});

async function resetCurrentCard(adapter: MaintenanceAdapter) {
  const harness = await connect(adapter);
  const current = await harness.inspect('action_mixed_reset_inspect');
  const prepared = await harness.send({ type: 'prepare-reset', actionId: 'action_mixed_reset_prepare', inspectionId: current.inspectionId });
  if (prepared.type !== 'reset-prepared') throw new TypeError(`Unexpected ${JSON.stringify(prepared)}`);
  return { prepared, apply: () => harness.apply(prepared, 'action_mixed_reset_apply') };
}

/** Both books claim Alice; Bob alone links the first and Alice alone the second. */
function sharedThenExclusive() {
  const adapter = new MaintenanceAdapter();
  adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a), userEntry(7, 'mine')]);
  adapter.books.set(names.b, [binding(ids.b, 'alice.png'), ledger(ids.b)]);
  adapter.bindings = { primary: null, additional: [names.b] };
  adapter.cards.set('bob.png', { name: 'Bob', links: [names.a] });
  return adapter;
}

it('applies an unchanged reset that keeps one book and deletes a later one', async () => {
  const adapter = sharedThenExclusive();
  const { prepared, apply } = await resetCurrentCard(adapter);
  expect(prepared.summary.worldbookNames).toEqual([names.b]);

  expect(await apply()).toMatchObject({ type: 'maintenance-result', inspection: { currentCard: { ownershipBlocked: false } } });
  expect(adapter.calls).toEqual([`detach:${names.a}`, 'rebind', `delete:${names.b}`]);
  expect(adapter.books.get(names.a)?.map(({ name }) => name)).toEqual([WORKSHOP_TAVERN_LEDGER_ENTRY_NAME, 'User entry 7']);
  expect(adapter.cards.get('bob.png')?.links).toEqual([names.a]);
  await expect(runPromise(readWorkshopTavernRuntimeContent(adapter))).resolves.toMatchObject({ entities: [] });
});

it.each([
  ['its links', (adapter: MaintenanceAdapter) => { adapter.cards.set('bob.png', { name: 'Bob', links: [] }); }],
  ['a kept book', (adapter: MaintenanceAdapter) => { adapter.books.get(names.a)!.push(userEntry(8, 'added since')); }],
] as const)('refuses a prepared reset before writing when %s changed', async (_what, change) => {
  const adapter = sharedThenExclusive();
  const { apply } = await resetCurrentCard(adapter);
  change(adapter);
  expect(await apply()).toMatchObject({ type: 'failure', code: 'stale', partial: false });
  expect(adapter.calls).toEqual([]);
});

it.each([
  ['the host cannot rewrite it', (adapter: MaintenanceAdapter) => {
    adapter.installationMaintenance = { ...adapter.installationMaintenance, detachWorldbookBinding: false };
  }],
  // The host removes every Binding of a book at once.
  ['it also holds another card\'s claim', (adapter: MaintenanceAdapter) => {
    adapter.books.get(names.a)!.push({ ...binding(ids.a, 'bob.png'), uid: 9 });
  }],
] as const)('reports a reset as incomplete when a kept book still claims the card because %s', async (_reason, arrange) => {
  const errors = captureConsoleErrors();
  const adapter = sharedThenExclusive();
  arrange(adapter);
  const before = structuredClone(adapter.books.get(names.a));
  const { apply } = await resetCurrentCard(adapter);
  expect(await apply()).toMatchObject({
    type: 'failure', partial: true,
    diagnostic: { stage: 'apply-final-verification', field: 'repair-target', reason: 'repair-postcondition' },
  });
  // Everything that could be cleaned up is, and the kept book is untouched.
  expect(adapter.calls).toEqual(['rebind', `delete:${names.b}`]);
  expect(adapter.books.get(names.a)).toEqual(before);
  expect(errors).toHaveBeenCalled();
});

it('reports a reset as incomplete when detaching a kept book changes more than its claim', async () => {
  captureConsoleErrors();
  const adapter = sharedThenExclusive();
  adapter.detachDropsLedger = true;
  const { apply } = await resetCurrentCard(adapter);
  expect(await apply()).toMatchObject({ type: 'failure', partial: true, diagnostic: { reason: 'repair-postcondition' } });
});

it('reports nothing written when the confirming read of a global reset fails or finds a change', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const [answer, code] of [
    [Effect.fail(new Error('Read failed')), 'write-failed'],
    [Effect.succeed({ planHash: 'e'.repeat(64), summary: new MaintenanceAdapter().globalResetSummary }), 'stale'],
  ] as const) {
    const adapter = new MaintenanceAdapter();
    adapter.installationGlobalReset = true;
    const harness = await connect(adapter);
    const prepared = await harness.send({ type: 'prepare-global-reset', actionId: `action_global_${code}_prepare` });
    if (prepared.type !== 'global-reset-prepared') throw new TypeError(`Unexpected ${prepared.type}`);
    adapter.prepareGlobalReset = () => answer;
    expect(await harness.apply(prepared, `action_global_${code}_apply`)).toMatchObject({
      type: 'failure', code, partial: false, diagnostic: { stage: 'apply-preflight' },
      evidence: { persistence: { completion: 'not-submitted', writes: [] } },
    });
    expect(adapter.calls).toEqual([]);
  }
});

it('gives the writes of a 350-card global reset their full budget after slow reads', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const clock = createVirtualTimers();
  const host = createOwnerHost({ timers: clock.port });
  const cards = new Map(Array.from({ length: 350 }, (_, index) => {
    const avatar = index === 0 ? 'alice.png' : `card-${index}.png`;
    return [avatar, { avatar, name: avatar, data: { name: avatar, extensions: {
      regex_scripts: [{ scriptName: '[MOD][One][1.0.0][mod:pub.one#0123456789abcdef][entry_one]' }],
    } as Record<string, unknown> } }] as const;
  }));
  host.page.characterId = 'alice.png';
  host.page.characterName = 'Alice';
  host.page.bindings = { primary: null, additional: [] };
  host.page.listedWorldbooks = [];
  Object.assign(host.context, { characterId: 0, characters: [...cards.values()] });
  const startedAt = clock.port.now();
  const writes: number[] = [];
  let reads = 0;
  host.hooks.respond = ({ pathname, body }) => {
    if (pathname === '/api/characters/all') {
      return jsonResponse([...cards.keys()].map((avatar) => ({ avatar, name: avatar, shallow: true })));
    }
    if (pathname === '/api/characters/get') {
      // 350 reads take 105 seconds, longer than one write step may run.
      reads += 1;
      clock.advance(300);
      return jsonResponse(cards.get((body as { avatar_url: string }).avatar_url));
    }
    if (pathname === '/api/characters/merge-attributes') {
      writes.push(clock.port.now() - startedAt);
      clock.advance(100);
      return jsonResponse({});
    }
    return undefined;
  };
  const owner = createSillyTavernWorkshopAdapter(
    createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule, { timers: clock.port }),
    { timers: clock.port },
  );
  const harness = await connect(owner, clock.port);
  const prepared = await harness.send({ type: 'prepare-global-reset', actionId: 'action_global_large_prepare' });
  if (prepared.type !== 'global-reset-prepared') throw new TypeError(`Unexpected ${JSON.stringify(prepared)}`);
  reads = 0;
  await harness.apply(prepared, 'action_global_large_apply');
  expect(writes).toHaveLength(350);
  expect(reads).toBeGreaterThanOrEqual(350);
  // Every write went out inside the 60 seconds that began with the first one.
  expect(writes.at(-1)! - writes[0]!).toBeLessThan(60_000);
});

it('reads a finished global reset once more when its inspection fails, and replays the recorded result', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const adapter = new MaintenanceAdapter();
  adapter.installationGlobalReset = true;
  const harness = await connect(adapter);
  const prepared = await harness.send({ type: 'prepare-global-reset', actionId: 'action_global_retry_prepare' });
  if (prepared.type !== 'global-reset-prepared') throw new TypeError(`Unexpected ${prepared.type}`);
  const scan = adapter.scanInstallations.bind(adapter);
  let reads = 0;
  adapter.scanInstallations = () => { reads += 1; return reads === 1 ? Effect.fail(new Error('Read failed')) : scan(); };
  expect((await harness.apply(prepared, 'action_global_retry_apply')).type).toBe('maintenance-result');
  expect(reads).toBe(2);
  expect((await harness.apply(prepared, 'action_global_retry_apply')).type).toBe('maintenance-result');
  expect(adapter.calls).toEqual(['global-reset']);
});

it('names the write when a global reset fails after submission', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const adapter = new MaintenanceAdapter();
  adapter.installationGlobalReset = true;
  adapter.applyGlobalReset = () => Effect.fail(new Error('Tavern stopped answering'));
  const harness = await connect(adapter);
  const prepared = await harness.send({ type: 'prepare-global-reset', actionId: 'action_global_fail_prepare' });
  if (prepared.type !== 'global-reset-prepared') throw new TypeError(`Unexpected ${prepared.type}`);
  expect(await harness.apply(prepared, 'action_global_fail_apply')).toMatchObject({
    type: 'failure', diagnostic: { stage: 'apply-write', field: 'worldbook-bindings' },
    evidence: {
      changes: { kind: 'global-reset' },
      persistence: { status: 'recorded', completion: 'unknown', writes: [{ target: 'global-reset', outcome: 'unknown' }] },
    },
  });
});

it('retires a prepared reset when another repair is prepared', async () => {
  const adapter = new MaintenanceAdapter();
  adapter.books.set(names.a, [binding(ids.a, 'alice.png')]);
  adapter.bindings = { primary: null, additional: [names.a] };
  adapter.installationGlobalReset = true;
  const harness = await connect(adapter);
  const current = await harness.inspect('action_retire_inspect');
  const reset = await harness.send({ type: 'prepare-reset', actionId: 'action_retire_reset', inspectionId: current.inspectionId });
  if (reset.type !== 'reset-prepared') throw new TypeError(`Unexpected ${reset.type}`);
  await harness.send({ type: 'prepare-global-reset', actionId: 'action_retire_global' });
  expect(await harness.apply(reset, 'action_retire_apply')).toMatchObject({ type: 'failure', code: 'stale' });
  expect(adapter.calls).toEqual([]);
});

it('prepares and applies the independent all-character factory reset', async () => {
  const adapter = new MaintenanceAdapter();
  adapter.installationGlobalReset = true;
  const harness = await connect(adapter);
  const prepared = await harness.send({
    type: 'prepare-global-reset',
    actionId: 'action_global_reset_prepare',
  });
  expect(prepared.type).toBe('global-reset-prepared');
  if (prepared.type !== 'global-reset-prepared') return;
  expect(prepared.summary).toMatchObject({ characters: 2, worldbooks: 1, unrecognized: 1, retained: 1 });
  const result = await harness.apply(prepared, 'action_global_reset_apply');
  expect(result.type).toBe('maintenance-result');
  expect(adapter.calls).toContain('global-reset');
});

it.each(['5.4.2', '5.5.0', '5.6.0'] as const)('carries all configured bundles through the migration bridge using real %s titles', async (coreVersion) => {
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.7.1' });
  adapter.describeCharacterLinks = () => Effect.succeed({ cards: [], complete: true, migrationCards: [
    { characterId: 'bob.png', primary: 'Bob', coreVersion },
  ] });
  const source = await loadVerifiedCardCoreSnapshot(coreVersion);
  const entries = source.card.entries.flatMap(({ sourceBinding }) => sourceBinding.sourceType === 'worldbook' ? [{
    ...binding(ids.a, 'bob.png'), uid: sourceBinding.sourceId, name: sourceBinding.sourceName,
    enabled: sourceBinding.sourceId % 2 === 0,
  }] : []);
  const originalRead = adapter.readWorldbook.bind(adapter);
  adapter.readWorldbook = name => name === 'Bob' ? Effect.succeed({ name, entries, unusableItems: [] }) : originalRead(name);
  const inspection = await (await connect(adapter)).inspect();
  const members = new Set(builtinDlcs.flatMap(bundle => bundle.memberEntryIds));
  const expected = source.card.entries.flatMap(({ entryId, sourceBinding }) =>
    members.has(entryId) && sourceBinding.sourceType === 'worldbook'
      ? [{ entryId, enabled: sourceBinding.sourceId % 2 === 0 }] : []);
  expect(inspection.switchSources?.[0]?.label).toBe(`${getCardManifestRegistration(coreVersion)!.formalName} (1)`);
  expect(inspection.switchSources?.[0]?.switches).toHaveLength(expected.length);
  expect(inspection.switchSources?.[0]?.switches).toEqual(expect.arrayContaining(expected));
});

it.each(['5.4.2', '5.6.0'] as const)('carries the %s Regex DLC switches matched by ID and script name', async (coreVersion) => {
  // Its primary book cannot be read; the Regex switches are carried all the same.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.5' });
  const [creator, mvu, chiyu] = ['daoyuan.regex.开局创造人物2', 'daoyuan.regex.mvu_statusbar', 'daoyuan.regex.吃鱼_mvu状态栏_v1_9_5']
    .map(entryId => cardBuiltinRegexes(coreVersion).get(entryId)!);
  adapter.describeCharacterLinks = () => Effect.succeed({ cards: [], complete: true, migrationCards: [{
    characterId: 'bob.png', primary: 'Missing', coreVersion, regexes: [
      { id: creator![0], scriptName: creator![1], enabled: false },
      { id: mvu![0], scriptName: mvu![1], enabled: false },
      // A renamed Regex is no longer the reviewed one.
      { id: chiyu![0], scriptName: 'My status bar', enabled: true },
    ],
  }] });
  const inspection = await (await connect(adapter)).inspect();
  expect(inspection.switchSources).toEqual([expect.objectContaining({ label: `${getCardManifestRegistration(coreVersion)!.formalName} (1)`, switches: [
    { entryId: 'daoyuan.regex.开局创造人物2', enabled: false },
    { entryId: 'daoyuan.regex.mvu_statusbar', enabled: false },
  ] })]);
});

async function prepareRepairs(...args: Parameters<typeof requestRepairs>) {
  const result = await requestRepairs(...args);
  if (result.type !== 'maintenance-prepared') throw new TypeError(JSON.stringify(result));
  return result;
}

function recordOf(inspection: WorkshopTavernInstallationInspectionV1, worldbookName: string) {
  const record = inspection.records.find((candidate) => candidate.worldbookName === worldbookName);
  if (record === undefined) throw new TypeError(`Expected a record for ${worldbookName}`);
  return record;
}

/** A: bound to Alice. B: an unlinked second claimant of Alice. */
function twoClaimants(): MaintenanceAdapter {
  const adapter = new MaintenanceAdapter();
  adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a), userEntry(5, 'kept')]);
  adapter.books.set(names.b, [binding(ids.b, 'alice.png'), ledger(ids.b)]);
  adapter.bindings = { primary: null, additional: ['Personal notes', names.a] };
  return adapter;
}

async function requestRepairs(
  harness: Awaited<ReturnType<typeof connect>>,
  inspection: WorkshopTavernInstallationInspectionV1,
  repairs: readonly RepairByName[],
) {
  return harness.send({
    type: 'prepare-maintenance',
    actionId: 'action_prepare_0001',
    inspectionId: inspection.inspectionId,
    repairs: repairs.map(({ op, worldbookName }) => ({ op, handle: recordOf(inspection, worldbookName).handle })),
  });
}

type RepairByName = Readonly<{ op: 'bind' | 'unbind' | 'detach' | 'delete'; worldbookName: string }>;

/**
 * Inspections whose current-card repair sets the frame's doctor model
 * builds. The records and sets are mirrored in the previewer's
 * doctor-model.test.ts: every set listed there must pass this host's
 * prepare postcondition and leave the card healthy.
 */
const doctorScenarios: readonly Readonly<{
  name: string;
  setup(adapter: MaintenanceAdapter): void;
  records: Readonly<Record<string, Readonly<{
    status: WorkshopTavernInstallationInspectionV1['records'][number]['status'];
    reasons: readonly string[];
    relation: WorkshopTavernInstallationInspectionV1['records'][number]['owner']['relation'];
    linkedByCurrentCard: boolean;
    actions: readonly string[];
  }>>>;
  sets: readonly (readonly RepairByName[])[];
  /** Incomplete sets the host must refuse at prepare. */
  refused?: readonly (readonly RepairByName[])[];
}>[] = [
  {
    name: 'a damaged unlinked claim beside a bound installation and a dangling link',
    setup(adapter) {
      adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a)]);
      adapter.books.set(names.d, [binding(ids.d, 'alice.png')]);
      adapter.bindings = { primary: null, additional: [names.a, 'DaoYuan Workshop · gone'] };
    },
    records: {
      [names.a]: { status: 'bound', reasons: [], relation: 'current', linkedByCurrentCard: true, actions: ['delete'] },
      [names.d]: {
        status: 'invalid',
        reasons: ['ledger-count'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['detach', 'delete'],
      },
      'DaoYuan Workshop · gone': {
        status: 'dangling', reasons: ['worldbook-missing'], relation: 'current', linkedByCurrentCard: true, actions: ['unbind'],
      },
    },
    sets: [[
      { op: 'detach', worldbookName: names.d },
      { op: 'unbind', worldbookName: 'DaoYuan Workshop · gone' },
    ]],
    refused: [[{ op: 'unbind', worldbookName: 'DaoYuan Workshop · gone' }]],
  },
  {
    name: 'a damaged claim the card links',
    setup(adapter) {
      adapter.books.set(names.d, [binding(ids.d, 'alice.png'), ledger(ids.b)]);
      adapter.bindings = { primary: null, additional: [names.d] };
    },
    records: {
      [names.d]: {
        status: 'invalid',
        reasons: ['installation-mismatch'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach', 'delete'],
      },
    },
    sets: [[{ op: 'detach', worldbookName: names.d }]],
  },
  {
    name: 'an installation another card also links',
    setup(adapter) {
      adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a)]);
      adapter.bindings = { primary: null, additional: [names.a] };
      adapter.cards.set('bob.png', { name: 'Bob', links: [names.a] });
    },
    records: {
      [names.a]: {
        status: 'ambiguous',
        reasons: ['character-mismatch'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach'],
      },
    },
    sets: [],
  },
  {
    name: 'an unlinked claimant another card links',
    setup(adapter) {
      adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a)]);
      adapter.cards.set('bob.png', { name: 'Bob', links: [names.a] });
    },
    records: {
      [names.a]: {
        status: 'ambiguous',
        reasons: ['character-mismatch'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['bind', 'detach'],
      },
    },
    sets: [[{ op: 'bind', worldbookName: names.a }]],
  },
  {
    name: 'a second claimant another card links',
    setup(adapter) {
      adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a)]);
      adapter.books.set(names.c, [binding(ids.c, 'alice.png'), ledger(ids.c)]);
      adapter.bindings = { primary: null, additional: [names.a] };
      adapter.cards.set('bob.png', { name: 'Bob', links: [names.c] });
    },
    records: {
      [names.a]: {
        status: 'ambiguous',
        reasons: ['multiple-candidates'],
        relation: 'current',
        linkedByCurrentCard: true,
        actions: ['detach', 'delete'],
      },
      [names.c]: {
        status: 'ambiguous',
        reasons: ['character-mismatch', 'multiple-candidates'],
        relation: 'current',
        linkedByCurrentCard: false,
        actions: ['bind', 'detach'],
      },
    },
    sets: [
      [{ op: 'detach', worldbookName: names.c }],
      [{ op: 'detach', worldbookName: names.a }, { op: 'bind', worldbookName: names.c }],
    ],
  },
];

/** Captures the console line a failure test expects; each test asserts its own. */
function captureConsoleErrors() {
  return vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

describe('Workshop Tavern installation maintenance', () => {
  describe.each(doctorScenarios)('doctor sets for $name', (scenario) => {
    it('offers the mirrored records and refuses incomplete sets', async () => {
      const adapter = new MaintenanceAdapter();
      scenario.setup(adapter);
      const harness = await connect(adapter);
      const inspection = await harness.inspect();
      for (const [worldbookName, expected] of Object.entries(scenario.records)) {
        const { status, reasons, owner, actions } = recordOf(inspection, worldbookName);
        expect({ status, reasons, relation: owner.relation, linkedByCurrentCard: owner.linkedByCurrentCard, actions })
          .toEqual(expected);
      }
      // A card the doctor leaves alone is healthy for the host too.
      expect(inspectCurrentCardOwnership(await runPromise(adapter.scanInstallations())).healthy)
        .toBe(scenario.sets.length === 0);
      for (const repairs of scenario.refused ?? []) {
        expect(await requestRepairs(harness, inspection, repairs)).toMatchObject({
          type: 'failure',
          code: 'input-invalid',
          diagnostic: { reason: 'repair-postcondition' },
        });
      }
    });

    it.each(scenario.sets.map((repairs) => ({ repairs, label: repairs.map(({ op }) => op).join('+') })))(
      'prepares and applies $label to a healthy card',
      async ({ repairs }) => {
        const adapter = new MaintenanceAdapter();
        scenario.setup(adapter);
        const harness = await connect(adapter);
        const prepared = await prepareRepairs(harness, await harness.inspect(), repairs);

        expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({ type: 'maintenance-result' });
        expect(inspectCurrentCardOwnership(await runPromise(adapter.scanInstallations())).healthy).toBe(true);
      },
    );
  });

  it('classifies every book and link without failing on one unreadable book', async () => {
    const adapter = new MaintenanceAdapter();
    const dangling = 'DaoYuan Workshop · deleted elsewhere';
    adapter.books.set(names.a, [binding(ids.a, 'alice.png'), ledger(ids.a)]);
    adapter.books.set(names.b, [binding(ids.b, 'bob.png'), ledger(ids.b)]);
    adapter.books.set(names.c, [binding(ids.c, 'carol.png'), ledger(ids.c)]);
    adapter.books.set(names.e, [ledger(ids.e)]);
    adapter.books.set('DaoYuan Workshop · unreadable', []);
    adapter.books.set('DaoYuan Workshop · invalid', [binding(ids.a, 'alice.png'), binding(ids.a, 'bob.png')]);
    adapter.unreadable.add('DaoYuan Workshop · unreadable');
    adapter.bindings = { primary: null, additional: [names.a, dangling] };
    adapter.cards.set('bob.png', { name: 'Bob', links: [names.b] });
    const { inspect } = await connect(adapter);

    const inspection = await inspect();
    // The unreadable book is listed, but its ownership was never checked.
    expect(inspection.coverage).toEqual({ worldbooksComplete: false, omittedWorldbookCount: 0, characterLinks: 'all-cards' });
    expect(inspection.currentCard).toMatchObject({ displayName: 'Alice', ownershipBlocked: true });
    expect(inspection.currentCard.managedHandle).toBe(recordOf(inspection, names.a).handle);
    expect(recordOf(inspection, names.a)).toMatchObject({
      status: 'bound',
      owner: { relation: 'current', displayName: 'Alice', linkedByCurrentCard: true, linkingCardCount: 1 },
      installation: { revision: 1, packages: [{ packageId: 'mod:publisher.example', installationOwnership: 'manual' }] },
      actions: ['delete'],
    });
    expect(recordOf(inspection, names.b)).toMatchObject({
      status: 'bound',
      owner: { relation: 'other', displayName: 'Bob', linkedByCurrentCard: false, linkingCardCount: 1 },
      actions: [],
    });
    expect(recordOf(inspection, names.c)).toMatchObject({
      status: 'orphan',
      reasons: ['unbound', 'claimant-missing'],
      owner: { relation: 'missing', displayName: null },
      actions: ['delete'],
    });
    expect(recordOf(inspection, names.e)).toMatchObject({ status: 'detached', owner: { relation: 'none' } });
    expect(recordOf(inspection, 'DaoYuan Workshop · unreadable')).toMatchObject({
      status: 'unreadable',
      installation: null,
      diagnostic: { reason: 'host-operation-timeout' },
      actions: [],
    });
    // Its second Binding still claims Alice, so it is her problem to release.
    expect(recordOf(inspection, 'DaoYuan Workshop · invalid')).toMatchObject({
      status: 'invalid',
      reasons: expect.arrayContaining(['binding-count', 'ledger-count']),
      owner: { relation: 'current', linkedByCurrentCard: false },
      actions: ['detach', 'delete'],
    });
    expect(recordOf(inspection, dangling)).toMatchObject({
      status: 'dangling',
      reasons: ['worldbook-missing'],
      owner: { relation: 'current', linkedByCurrentCard: true },
      actions: ['unbind'],
    });
    // The current card's records lead; character IDs never cross the wire.
    expect(inspection.records.slice(0, 3).map(({ worldbookName }) => worldbookName))
      .toEqual([names.a, 'DaoYuan Workshop · invalid', dangling]);
    expect(JSON.stringify(inspection)).not.toMatch(/alice\.png|bob\.png|carol\.png/u);
  });

  /**
   * One host, read by an ordinary capture and by maintenance: the card's
   * bound installation is healthy and an unlinked Workshop book answers
   * `response`. The previewer's doctor-model.test.ts mirrors this inspection.
   */
  async function unreadableCandidateHost(response: HostResponse) {
    const adapter = new MaintenanceAdapter();
    const unreadable = names.c;
    adapter.bindings = { primary: null, additional: [names.a] };
    const host = createOwnerHost();
    host.page.characterId = adapter.characterId;
    host.page.characterName = 'Alice';
    host.page.bindings = adapter.bindings;
    host.setPersistedAdditional([names.a]);
    Object.assign(host.context, {
      characterId: 0,
      characters: { 0: { avatar: adapter.characterId, name: 'Alice', data: { extensions: {} } } },
    });
    host.hooks.respond = ({ pathname, body }) => {
      if (pathname === '/api/characters/get') return jsonResponse({ data: { extensions: {} } });
      return pathname === '/api/worldinfo/get' && (body as { name?: unknown }).name === unreadable
        ? response
        : undefined;
    };
    const owner = createSillyTavernWorkshopAdapter(
      createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule),
    );
    // The bound installation is saved the way an apply saves it.
    await runPromise(owner.replaceWorldbook(names.a, null, [binding(ids.a, 'alice.png'), ledger(ids.a)]));
    // SillyTavern lists the other book, but every read of it fails: its native
    // loader caches nothing and returns null, and the persisted read answers `response`.
    host.server.worldNames = [names.a, unreadable];
    host.page.listedWorldbooks = [names.a, unreadable];
    adapter.readScope = (options) => owner.createReadScope(options);
    adapter.scanInstallations = () => owner.scanInstallations();
    return { harness: await connect(adapter), unreadable };
  }

  const unreadableResponses = [
    ['fails', { ok: false, status: 500 }, { reason: 'host-http-error', providerStatus: 500 }],
    // #1406: a stored book without its entry collection.
    ['is malformed', jsonResponse({ name: 'private damaged book' }), { reason: 'worldbook-response-invalid' }],
  ] as const;

  it.each(unreadableResponses)('keeps refusing an ordinary capture while an unlinked Workshop book %s', async (_title, response) => {
    const errors = captureConsoleErrors();
    const { harness } = await unreadableCandidateHost(response);
    expect(await harness.send({ type: 'capture-snapshot', actionId: 'action_capture_0001' })).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
      partial: false,
      // The native loader returns nothing for a failed request too, so both read as malformed.
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry', reason: 'worldbook-response-invalid' },
    });
    expect(errors).toHaveBeenCalledOnce();
  });

  it.each(unreadableResponses)('names the unlinked Workshop book that %s and keeps the readable installation', async (_title, response, cause) => {
    const { harness, unreadable } = await unreadableCandidateHost(response);
    const inspection = await harness.inspect();
    expect(inspection.coverage.worldbooksComplete).toBe(false);
    expect(inspection.currentCard).toMatchObject({ managedHandle: recordOf(inspection, names.a).handle });
    expect(recordOf(inspection, names.a)).toMatchObject({ status: 'bound', owner: { relation: 'current' } });
    expect(recordOf(inspection, unreadable)).toMatchObject({
      status: 'unreadable',
      owner: { relation: 'unknown', linkedByCurrentCard: false },
      diagnostic: cause,
      actions: [],
    });
    expect(JSON.stringify(inspection)).not.toContain('private damaged book');
  });

  it('narrows to the current card and blocks deletion without every card\'s links', async () => {
    const adapter = new MaintenanceAdapter();
    adapter.installationMaintenance = { characterLinks: false, detachWorldbookBinding: true, deleteWorldbook: true };
    adapter.books.set(names.b, [binding(ids.b, 'bob.png'), ledger(ids.b)]);
    const { inspect } = await connect(adapter);
    const inspection = await inspect();
    expect(inspection.coverage.characterLinks).toBe('current-card');
    expect(recordOf(inspection, names.b)).toMatchObject({ status: 'bound', owner: { relation: 'unknown' } });
    expect(recordOf(inspection, names.b).actions).not.toContain('delete');
  });

  it('preserves a readable renamed installation and the cause of a failed link scan', async () => {
    const adapter = new MaintenanceAdapter();
    const renamed = `${names.b} copy`;
    adapter.books.set(renamed, [binding(ids.b, 'bob.png'), ledger(ids.b)]);
    adapter.books.set(names.c, []);
    adapter.unreadable.add(names.c);
    adapter.describeCharacterLinks = () => fromAsync(async () => {
      throw new WorkshopTavernHostError('host-operation-timeout', 'Character links timed out');
    });
    const { inspect } = await connect(adapter);
    const inspection = await inspect();
    expect(inspection.coverage).toMatchObject({
      characterLinks: 'current-card',
    });
    const source = recordOf(inspection, renamed);
    expect(source).toMatchObject({
      reasons: ['name-mismatch'],
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-bindings', reason: 'host-operation-timeout' },
      owner: { relation: 'unknown' },
      installation: { packages: [{ packageId: 'mod:publisher.example', installationOwnership: 'manual' }] },
    });
    expect(source.actions).not.toContain('delete');
    expect(recordOf(inspection, names.c).diagnostic).toMatchObject({ field: 'worldbook-control-entry' });
  });

  it('rejects an expired inspection and a repair it did not offer', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const first = await harness.inspect();
    await harness.inspect('action_inspect_0002');
    expect(await requestRepairs(harness, first, [{ op: 'detach', worldbookName: names.b }])).toMatchObject({
      type: 'failure',
      code: 'stale',
      diagnostic: { stage: 'installation-maintenance', field: 'inspection', reason: 'inspection-expired' },
    });
    const current = await harness.inspect('action_inspect_0003');
    expect(await requestRepairs(harness, current, [{ op: 'unbind', worldbookName: names.a }])).toMatchObject({
      type: 'failure',
      code: 'input-invalid',
      diagnostic: { field: 'repair-selection', reason: 'repair-unsupported' },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('requires a repair set that leaves the current card one bound installation', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const inspection = await harness.inspect();
    expect(recordOf(inspection, names.a)).toMatchObject({ status: 'ambiguous', reasons: ['multiple-candidates'] });
    expect(recordOf(inspection, names.b).actions).toEqual(['bind', 'detach', 'delete']);
    for (const repairs of [
      [{ op: 'bind', worldbookName: names.b }],
      [{ op: 'detach', worldbookName: names.a }],
    ] as const) {
      expect(await requestRepairs(harness, inspection, repairs)).toMatchObject({
        type: 'failure',
        code: 'input-invalid',
        diagnostic: { stage: 'installation-maintenance', field: 'repair-selection', reason: 'repair-postcondition' },
      });
    }
    expect(await requestRepairs(harness, inspection, [{ op: 'detach', worldbookName: names.b }])).toMatchObject({
      type: 'maintenance-prepared',
      inspectionId: inspection.inspectionId,
      summary: { bind: 0, unbind: 0, detach: 1, delete: 0 },
    });
  });

  it('keeps the chosen claimant: detach, then one rebind, then delete, verified durably', async () => {
    const adapter = twoClaimants();
    adapter.books.set(names.e, [ledger(ids.e)]);
    adapter.bindings = { primary: null, additional: ['Personal notes', names.a, names.e] };
    const harness = await connect(adapter);
    const inspection = await harness.inspect();
    const prepared = await prepareRepairs(harness, inspection, [
      { op: 'delete', worldbookName: names.e },
      { op: 'bind', worldbookName: names.b },
      { op: 'detach', worldbookName: names.a },
    ]);

    expect(prepared.summary).toEqual({ bind: 1, unbind: 0, detach: 1, delete: 1 });

    const start = harness.emitted.length;
    const result = await harness.apply(prepared, 'action_apply_0001');
    expect(adapter.calls).toEqual([`detach:${names.a}`, 'rebind', `delete:${names.e}`]);
    expect(harness.emitted.slice(start).map((message) => (
      message.type === 'apply-state' ? message.state : message.type
    ))).toEqual(['preflight', 'mutating', 'verifying', 'maintenance-result']);
    expect(adapter.bindings).toEqual({ primary: null, additional: ['Personal notes', names.b] });
    expect(adapter.books.has(names.e)).toBe(false);
    // Detaching removes only the Binding; the Ledger and user entries stay.
    expect(adapter.books.get(names.a)!.map(({ name }) => name)).toEqual([WORKSHOP_TAVERN_LEDGER_ENTRY_NAME, 'User entry 5']);
    if (result.type !== 'maintenance-result') throw new TypeError(JSON.stringify(result));
    expect(recordOf(result.inspection, names.b)).toMatchObject({ status: 'bound', owner: { relation: 'current' } });
    expect(recordOf(result.inspection, names.a)).toMatchObject({ status: 'detached' });
    expect(result.inspection.currentCard).toMatchObject({
      ownershipBlocked: false,
      managedHandle: recordOf(result.inspection, names.b).handle,
    });

    // A lost terminal is replayed exactly, without writing again.
    const replay = await harness.apply(prepared, 'action_apply_0001');
    expect(replay).toEqual(result);
    expect(adapter.calls).toHaveLength(3);
  });

  it.each([
    { failure: 'the book to delete has a local edit', code: 'stale', reason: 'conflict-cache-diverged' },
    { failure: 'the detach loses its World Info loader', code: 'write-failed', reason: 'host-capability-unavailable' },
  ])('refuses a multi-book repair before any writes when $failure', async ({ code, reason }) => {
    const errors = captureConsoleErrors();
    const adapter = twoClaimants();
    adapter.books.set(names.e, [ledger(ids.e)]);
    const host = createOwnerHost();
    const owner = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule));
    adapter.checkWorldbookCache = owner.checkWorldbookCache;
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [
      { op: 'detach', worldbookName: names.a }, { op: 'bind', worldbookName: names.b }, { op: 'delete', worldbookName: names.e },
    ]);
    if (reason === 'host-capability-unavailable') delete host.context.loadWorldInfo;
    else host.worldInfoCache.set(names.e, { entries: { 1: { content: 'Local edit' } } });

    expect(await harness.apply(prepared, 'action_repair_cache_conflict')).toMatchObject({
      type: 'failure', code, partial: false,
      diagnostic: { stage: 'apply-preflight', field: 'worldbook', reason },
      evidence: { persistence: { completion: 'not-submitted', writes: [] } },
    });
    expect(adapter.calls).toEqual([]);
    expect(errors).toHaveBeenCalledTimes(reason === 'host-capability-unavailable' ? 1 : 0);
  });

  it('inspects, prepares and verifies a Helper deletion on a host without the World Info loader', async () => {
    const host = createOwnerHost();
    const character = { avatar: 'alice.png', name: 'Alice', data: { extensions: {} } };
    host.page.characterId = character.avatar;
    host.page.characterName = character.name;
    host.page.bindings = { primary: null, additional: [] };
    Object.assign(host.context, { characterId: 0, characters: [character] });
    delete host.context.loadWorldInfo;
    const reload = async () => { host.page.listedWorldbooks = [...host.server.worldbooks.keys()]; };
    host.hooks.reloadWorldbookList = reload;
    const load = host.loadWorldInfoModule;
    host.loadWorldInfoModule = async () => ({ ...await load(), updateWorldInfoList: reload });
    host.hooks.respond = ({ pathname }) => {
      if (pathname === '/api/characters/all') return jsonResponse([character]);
      if (pathname === '/api/characters/get') return jsonResponse(character);
    };
    host.server.worldbooks.set(names.e, { entries: {} });
    host.page.listedWorldbooks = [names.e];
    host.globals.deleteWorldbook = (name: string) => host.server.worldbooks.delete(name);
    const owner = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule));
    const harness = await connect(owner);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op: 'delete', worldbookName: names.e }]);

    expect(await harness.apply(prepared, 'action_delete_without_loader')).toMatchObject({
      type: 'maintenance-result', inspection: { records: [] },
    });
    expect(host.server.worldbooks.has(names.e)).toBe(false);
  });

  it('repairs a binding without reading a Worldbook cache', async () => {
    const adapter = new MaintenanceAdapter();
    adapter.books.set(names.b, [binding(ids.b, 'alice.png'), ledger(ids.b)]);
    const check = vi.fn(() => Effect.fail(new WorkshopTavernMutationConflictError({ conflict: 'cache-diverged' })));
    adapter.checkWorldbookCache = check;
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op: 'bind', worldbookName: names.b }]);

    expect(await harness.apply(prepared, 'action_repair_binding_only')).toMatchObject({ type: 'maintenance-result' });
    expect(adapter.bindings.additional).toEqual([names.b]);
    expect(check).not.toHaveBeenCalled();
  });

  it('refuses a changed preflight before any write', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const inspection = await harness.inspect();
    const prepared = await prepareRepairs(harness, inspection, [{ op: 'detach', worldbookName: names.b }]);

    adapter.books.get(names.b)!.push(userEntry(9, 'edited in another tab'));

    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(adapter.calls).toEqual([]);
    // The prepared plan is spent and the handles are gone.
    expect(await harness.apply(prepared, 'action_apply_0002')).toMatchObject({ type: 'failure', code: 'stale' });
    expect(await requestRepairs(harness, inspection, [{ op: 'detach', worldbookName: names.b }]))
      .toMatchObject({ type: 'failure', code: 'stale', diagnostic: { reason: 'inspection-expired' } });
  });

  it('rejects a plan hash that is not the prepared one', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op: 'detach', worldbookName: names.b }]);

    expect(await harness.send({
      type: 'apply-maintenance',
      actionId: 'action_apply_0001',
      previewId: prepared.previewId,
      planHash: 'f'.repeat(64),
    })).toMatchObject({ type: 'failure', code: 'stale' });
    expect(adapter.calls).toEqual([]);
  });

  it('reports a failure after a successful write as partial and stops the plan', async () => {
    const errors = captureConsoleErrors();
    const adapter = twoClaimants();
    adapter.failRebind = true;
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [
      { op: 'detach', worldbookName: names.a },
      { op: 'bind', worldbookName: names.b },
    ]);

    const failure = await harness.apply(prepared, 'action_apply_0001');
    expect(failure).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-write', field: 'worldbook-bindings' },
      evidence: {
        persistence: {
          writes: [
            // Detach is submitted; only a final inspection could confirm it.
            { target: 'managed-worldbook', outcome: 'unknown' },
            { target: 'character-binding', outcome: 'unknown' },
          ],
        },
        verification: { status: 'not-reached' },
      },
    });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern prepared maintenance failed'), expect.anything());
  });

  it('fails verification when the final inspection lacks the planned result', async () => {
    const errors = captureConsoleErrors();
    const adapter = twoClaimants();
    adapter.ignoreRebind = true;
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [
      { op: 'detach', worldbookName: names.a },
      { op: 'bind', worldbookName: names.b },
    ]);

    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: true,
      evidence: {
        changes: { kind: 'maintenance', bind: 1, unbind: 0, detach: 1, delete: 0 },
        verification: { status: 'mismatch', slot: 'installations' },
      },
    });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern prepared maintenance failed'), expect.anything());
  });

  it('fails verification when a detach persists more than the Binding removed', async () => {
    const errors = captureConsoleErrors();
    const adapter = twoClaimants();
    adapter.detachDropsLedger = true;
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [
      { op: 'detach', worldbookName: names.a },
      { op: 'bind', worldbookName: names.b },
    ]);

    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      partial: true,
      evidence: {
        // The detach save was only submitted; the final inspection disproved it.
        persistence: { writes: [{ target: 'managed-worldbook', outcome: 'unknown' }, { target: 'character-binding', outcome: 'confirmed' }] },
        verification: { status: 'mismatch', slot: 'installations' },
      },
    });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern prepared maintenance failed'), expect.anything());
  });

  it('fences the remaining writes when the character changes', async () => {
    const errors = captureConsoleErrors();
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [
      { op: 'detach', worldbookName: names.a },
      { op: 'bind', worldbookName: names.b },
    ]);

    adapter.onWrite = async (call) => {
      if (!call.startsWith('detach:')) return;
      adapter.characterId = 'bob.png';
      await harness.controller.handleCharacterChange(harness.emit);
    };
    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({ type: 'session-invalidated', reason: 'character-changed' });
    expect(adapter.calls).toEqual([`detach:${names.a}`]);
    expect(harness.emitted).toContainEqual(expect.objectContaining({
      type: 'failure',
      actionId: 'action_apply_0001',
      code: 'partial-apply',
      partial: true,
    }));
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Tavern prepared maintenance failed'), expect.anything());
  });

  it.each(['delete', 'bind'] as const)('does not submit a %s after closing during its final host read', async (op) => {
    const adapter = new MaintenanceAdapter();
    adapter.books.set(names.b, [binding(ids.b, 'alice.png'), ledger(ids.b)]);
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op, worldbookName: names.b }]);


    const host = createOwnerHost();
    const raw: unknown = JSON.parse(adapter.rawFingerprintOf(names.b)!);
    host.server.worldbooks.set(names.b, raw);
    host.page.characterId = adapter.characterId;
    host.page.bindings = adapter.bindings;
    host.globals.deleteWorldbook = (name: string) => host.server.worldbooks.delete(name);
    if (op === 'delete') {
      host.page.listedWorldbooks = [names.b];
      host.hooks.respond = ({ pathname }) => {
        if (pathname === '/api/worldinfo/get') harness.controller.invalidate();
        return undefined; // Let the persisted read finish normally.
      };
    } else {
      host.page.listedWorldbooks = [];
      host.hooks.reloadWorldbookList = async () => {
        harness.controller.invalidate();
        host.page.listedWorldbooks = [names.b];
      };
    }
    const owner = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule));
    adapter.deleteWorldbook = owner.deleteWorldbook;
    adapter.rebindCurrentCharacter = owner.rebindCurrentCharacter;
    expect(await harness.apply(prepared, 'action_repair_before_close')).toMatchObject({
      type: 'failure', code: 'session-invalid', partial: false,
      evidence: { persistence: { writes: [{
        target: op === 'delete' ? 'worldbook-deletion' : 'character-binding',
        outcome: 'not-submitted',
      }] } },
    });
    if (op === 'delete') expect(host.server.worldbooks.has(names.b)).toBe(true);
    else expect(host.writesOf('setCurrentCharLorebooks')).toEqual([]);
  });

  it('holds the single writer against every other business action', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op: 'detach', worldbookName: names.b }]);

    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let started!: () => void;
    const writeStarted = new Promise<void>((resolve) => { started = resolve; });
    adapter.onWrite = async () => {
      started();
      await released;
    };
    const pending = harness.apply(prepared, 'action_apply_0001');
    await writeStarted;
    for (const message of [
      { type: 'capture-snapshot', actionId: 'action_capture_0001' },
      { type: 'inspect-installations', actionId: 'action_inspect_0009' },
      { type: 'apply-prepared', actionId: 'action_applyp_0001', previewId: 'preview_0123456789' },
      { type: 'cancel', actionId: 'action_cancel_0001' },
    ] as const) {
      expect(await harness.send(message)).toMatchObject({ type: 'failure', actionId: message.actionId, code: 'busy' });
    }
    release();
    expect(await pending).toMatchObject({ type: 'maintenance-result' });
  });

  it('refuses a mutation while another action is still pending', async () => {
    const adapter = twoClaimants();
    const harness = await connect(adapter);
    const prepared = await prepareRepairs(harness, await harness.inspect(), [{ op: 'detach', worldbookName: names.b }]);

    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const scan = adapter.scanInstallations.bind(adapter);
    adapter.scanInstallations = () => fromAsync(async () => {
      await released;
      return runPromise(scan());
    });
    const pendingInspect = harness.send({ type: 'inspect-installations', actionId: 'action_inspect_0002' });
    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({ type: 'failure', code: 'busy' });
    release();
    await pendingInspect;
    expect(adapter.calls).toEqual([]);
  });

  it('blocks deleting a book another card links', async () => {
    const host = createOwnerHost();
    const alice = { avatar: 'alice.png', name: 'Alice', data: { extensions: {} } };
    const bob = { avatar: 'bob.png', name: 'Bob', data: { extensions: { world: '' } } };
    let primary = names.e;
    Object.assign(host.context, { characterId: 0, characters: [alice, bob] });
    Object.assign(host.page, { characterId: alice.avatar, characterName: alice.name, bindings: { primary: null, additional: [names.e] } });
    host.setPersistedAdditional([names.e]);
    host.hooks.respond = ({ pathname }) => {
      if (pathname === '/api/characters/all') return jsonResponse([alice, { ...bob, data: { extensions: { world: primary } } }]);
      if (pathname === '/api/characters/get') return jsonResponse(alice);
    };
    const remove = vi.fn((name: string) => host.server.worldbooks.delete(name));
    host.globals.deleteWorldbook = remove;
    const owner = createSillyTavernWorkshopAdapter(createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule));
    await runPromise(owner.replaceWorldbook(names.e, null, [ledger(ids.e)]));
    const harness = await connect(owner);
    const inspection = await harness.inspect();
    expect(recordOf(inspection, names.e)).toMatchObject({
      status: 'detached',
      owner: { linkedByCurrentCard: true, linkingCardCount: 2 },
      actions: ['unbind'],
    });
    expect(await requestRepairs(harness, inspection, [{ op: 'delete', worldbookName: names.e }]))
      .toMatchObject({ type: 'failure', code: 'input-invalid', diagnostic: { reason: 'repair-unsupported' } });

    // Once only this card links it, deleting also unlinks it here.
    primary = '';
    const deletable = await harness.inspect('action_inspect_0002');
    const prepared = await prepareRepairs(harness, deletable, [{ op: 'delete', worldbookName: names.e }]);

    // Another card links it after preparation: the fresh preflight refuses.
    primary = names.e;
    expect(await harness.apply(prepared, 'action_apply_0001')).toMatchObject({ type: 'failure', code: 'stale' });
    expect(remove).not.toHaveBeenCalled();
    expect(host.server.worldbooks.has(names.e)).toBe(true);
  });

  it('answers maintenance commands as unsupported without the capability', async () => {
    const adapter = twoClaimants();
    (adapter as { installationMaintenance: unknown }).installationMaintenance = null;
    let next = 0;
    const controller = new WorkshopTavernController({
      adapter,
      artifactVerifier: { verify: () => fromAsync(async () => { throw new Error('unused'); }) },
      channelId,
      sessionNonce,
      releaseId: 'local-test',
      generation: 1,
      createOpaqueId: () => `opaque_${String(++next).padStart(8, '0')}`,
    });
    const emitted: WorkshopTavernHostMessage[] = [];
    await controller.handle({
      ...frame(), type: 'handshake', actionId: 'connect_0123456789', capabilities: { pageOwnedChrome: true },
    }, (message) => emitted.push(message));
    expect(emitted.at(-1)).toMatchObject({ type: 'ready', capabilities: { installationMaintenance: false } });
    await controller.handle({ ...frame(), type: 'inspect-installations', actionId: 'action_inspect_0001' },
      (message) => emitted.push(message));
    expect(emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
      diagnostic: { stage: 'installation-maintenance', reason: 'host-capability-unavailable' },
    });
  });
});
