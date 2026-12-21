import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { builtinDlcs, cardBuiltinRegexes } from '@daoyuan/content/workshop-identity';
import type { WorkshopTavernHostMessage, WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';
import { describe, expect, it, vi } from 'vitest';

import { createSillyTavernWorkshopAdapter, WorkshopTavernMutationConflictError } from '../../adapters';
import { WORKSHOP_TAVERN_LEDGER_ENTRY_NAME } from '../../domain';
import { WorkshopTavernController } from '../controller';
import { WorkshopTavernHostError } from '../../host-operations/errors';
import { createWorkshopTavernOwnerBridge } from '../../entrypoint/owner-bridge';
import { createOwnerHost, jsonResponse } from '../../entrypoint/__fixtures__/owner-host';

import { inspectCurrentCardOwnership } from './classify';
import {
  MaintenanceAdapter,
  binding,
  channelId,
  connect,
  frame,
  ids,
  ledger,
  names,
  sessionNonce,
  userEntry,
} from './__fixtures__/maintenance-host';
import * as Effect from 'effect/Effect';
import { fromAsync } from '../../shared/__fixtures__/from-async';
import { runPromise } from '@daoyuan/effect-kit/run';

it('offers reviewed primary switches without a manual installation and keeps unreadable sources optional', async () => {
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.7' });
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
  const inspection = await (await connect(adapter)).inspect();
  expect(inspection.switchSources).toMatchObject([{ recordHandle: null, switches: [
    { entryId: 'daoyuan.character.桃幽', enabled: true },
    { entryId: 'daoyuan.worldbook.势力详情_桃花宗', enabled: false },
  ] }]);
  expect(adapter.calls).toEqual([]);
});

it.each(['5.4.2', '5.5.0', '5.6.0'] as const)('carries all configured bundles through the migration bridge using real %s titles', async (coreVersion) => {
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.7' });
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
  expect(inspection.switchSources?.[0]?.label).toBe(`${coreVersion} (1)`);
  expect(inspection.switchSources?.[0]?.switches).toHaveLength(expected.length);
  expect(inspection.switchSources?.[0]?.switches).toEqual(expect.arrayContaining(expected));
});

it.each(['5.4.2', '5.6.0'] as const)('carries the %s Regex DLC switches matched by ID and script name', async (coreVersion) => {
  const adapter = new MaintenanceAdapter();
  const scan = await runPromise(adapter.scanInstallations());
  adapter.scanInstallations = () => Effect.succeed({ ...scan, cardName: '《道渊》v5.7' });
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
  expect(inspection.switchSources).toEqual([expect.objectContaining({ label: `${coreVersion} (1)`, switches: [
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
   * bound installation is healthy and an unlinked Workshop book answers HTTP
   * 500. The previewer's doctor-model.test.ts mirrors this inspection.
   */
  async function unreadableCandidateHost() {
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
        ? { ok: false, status: 500 }
        : undefined;
    };
    const owner = createSillyTavernWorkshopAdapter(
      createWorkshopTavernOwnerBridge(host.window, undefined, host.loadWorldInfoModule),
    );
    // The bound installation is saved the way an apply saves it.
    await runPromise(owner.replaceWorldbook(names.a, null, [binding(ids.a, 'alice.png'), ledger(ids.a)]));
    // SillyTavern lists the other book, but every read of it fails: its native
    // loader caches nothing and returns null, and the persisted read is a 500.
    host.server.worldNames = [names.a, unreadable];
    host.page.listedWorldbooks = [names.a, unreadable];
    adapter.readScope = (options) => owner.createReadScope(options);
    adapter.scanInstallations = () => owner.scanInstallations();
    return { harness: await connect(adapter), unreadable };
  }

  it('keeps refusing an ordinary capture while an unlinked Workshop book is unreadable', async () => {
    const errors = captureConsoleErrors();
    const { harness } = await unreadableCandidateHost();
    expect(await harness.send({ type: 'capture-snapshot', actionId: 'action_capture_0001' })).toMatchObject({
      type: 'failure',
      code: 'host-incompatible',
      partial: false,
      // The candidate whose Workshop controls could not be read, whatever the read path.
      diagnostic: { stage: 'ownership-scan', field: 'worldbook-control-entry' },
    });
    expect(errors).toHaveBeenCalledOnce();
  });

  it('reports the readable installation and an incomplete ownership check for the same host', async () => {
    const { harness, unreadable } = await unreadableCandidateHost();
    const inspection = await harness.inspect();
    expect(inspection.coverage.worldbooksComplete).toBe(false);
    expect(inspection.currentCard).toMatchObject({ managedHandle: recordOf(inspection, names.a).handle });
    expect(recordOf(inspection, names.a)).toMatchObject({ status: 'bound', owner: { relation: 'current' } });
    expect(recordOf(inspection, unreadable)).toMatchObject({
      status: 'unreadable',
      owner: { relation: 'unknown', linkedByCurrentCard: false },
      diagnostic: { reason: 'host-http-error', providerStatus: 500 },
      actions: [],
    });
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
      evidence: { verification: { status: 'mismatch', slot: 'installations' } },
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
