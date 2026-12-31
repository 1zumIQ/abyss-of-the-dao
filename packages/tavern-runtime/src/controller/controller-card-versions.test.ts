import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { directoryInjectionVectors } from '@daoyuan/card-data/directory-injection/testing/vectors';
import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { getCardManifestRegistration } from '@daoyuan/content/versioning/cards';
import { cardBundles, injectionId } from '@daoyuan/content/workshop-identity';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { evaluateWorkshopEntryPatch } from '@daoyuan/domain/entry-patch';
import { workshopWorldbookTitle, type WorkshopTavernApplyPlan } from '@daoyuan/domain/tavern';
import { directoryControllersFor, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import { projectWorkshopDymodRegexToTavernV2, projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import {
  apply, applyPreparedMessage, capture, capturedSourcePackages, capturedSourceReplacements, createHarness, currentPlan, fixtureRelease, indexSha256,
  installationId, managedLedger, packageId, plan, planRelease, prepare, recordedMembership, registerSignedPatch, removalPlan,
  resetControllerFixtures, upgradedArtifactSha256, upgradedReleaseDocumentSha256,
} from './__fixtures__/controller';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import type { WorkshopTavernPinnedCard } from './bundle-bindings';
import { readWorkshopTavernRuntimeContent, type WorkshopDirectories } from './inventory';
import { createWorkshopTavernControlEntry, WORKSHOP_TAVERN_LEDGER_ENTRY_NAME } from '../domain/durable-state';
import { createWorkshopContentRuntime } from '../runtime/content';

type Snapshot = Awaited<ReturnType<typeof capture>>;
type PlanTarget = WorkshopTavernApplyPlan['target'];
type PlanReplacement = PlanTarget['replacements'][number];

const primaryBook = 'Card Book';

/** A registered card as its source ships it: the pinned card and the book and Regex the host shows. */
async function loadCard(version: string) {
  const name = getCardManifestRegistration(version)!.formalName;
  const core = await loadVerifiedCardCoreSnapshot(version);
  const published = await buildRegisteredCardOriginalsDocument(version, await readRegisteredCardSourceFile(version));
  const originals = new Map(Object.entries(decodeCardOriginalsDocument(published.json).originals).flatMap(([id, entry]) =>
    entry.status === 'available' ? [[id, entry.content] as const] : []));
  const card = { ...core.card, originals: { status: 'loaded', originals } } satisfies WorkshopTavernPinnedCard;
  const entries = core.card.entries.flatMap(({ entryId, kind, sourceBinding, defaultEnabled }) => {
    if (sourceBinding.sourceType !== 'worldbook' || (kind !== 'worldbook' && kind !== 'character') || !originals.has(entryId)) return [];
    const { worldbook } = workshopPatchedEntryContentSchema(kind, 'published').parse(originals.get(entryId));
    return [{ ...projectWorkshopDymodWorldbookToTavernV2(worldbook, sourceBinding.sourceName, defaultEnabled), uid: sourceBinding.sourceId }];
  });
  const regexes = core.card.entries.flatMap(({ entryId, sourceBinding }) => {
    if (sourceBinding.sourceType !== 'regex' || !originals.has(entryId)) return [];
    const original = workshopPatchedEntryContentSchema('regex', 'published').parse(originals.get(entryId));
    return [projectWorkshopDymodRegexToTavernV2(original, original.scriptName, original.id, !original.disabled)];
  });
  return { version, name, card, originals, entries, regexes };
}

type Card = Awaited<ReturnType<typeof loadCard>>;

const loadedCards = new Map<string, Promise<Card>>();
function registeredCard(version: string): Promise<Card> {
  const loaded = loadedCards.get(version) ?? loadCard(version);
  loadedCards.set(version, loaded);
  return loaded;
}

/**
 * A session on a registered card. `show` replaces the card in place: the
 * card's name, primary book and Regex change, the Managed Worldbook stays.
 */
async function cardHarness(version: string) {
  resetControllerFixtures();
  const adapter = new FakeAdapter();
  const pinned = new Map<string, WorkshopTavernPinnedCard>();
  let installations = 0;
  /** Starts another session, as reopening Workshop on the character shown now does. */
  const open = () => createHarness(adapter, {
    // A second character's recovery creates its own Workshop book.
    createInstallationId: () => installationId.replace(/.$/u, String(installations++)),
    coreCardSource: { resolve: ({ cardName }) => Effect.succeed(cardName === undefined ? null : pinned.get(cardName) ?? null) },
  });
  const show = async (shown: string) => {
    const card = await registeredCard(shown);
    pinned.set(card.name, card.card);
    adapter.state = {
      ...adapter.state,
      cardName: card.name,
      bindings: { ...adapter.state.bindings, primary: primaryBook },
      regexes: [...card.regexes],
      worldbooks: [{ name: primaryBook, entries: [...card.entries] }, ...adapter.state.worldbooks.filter(({ name }) => name !== primaryBook)],
    };
    return card;
  };
  const card = await show(version);
  return { adapter, harness: open(), card, show, open };
}

/** The card's built-in DLCs other than Workshop Injection. */
function bundleIds(version: string): string[] {
  return cardBundles(version).map(bundle => bundle.packageId).sort();
}

/** The one Regex of a Regex-only DLC on that card, and its entry. */
function bundleRegex(version: string, id: string) {
  const bundle = cardBundles(version).find(item => item.packageId === id)!;
  return { id: bundle.regexIds[0]!, entryId: bundle.memberEntryIds[0]! };
}

/** A plan from the captured installation and its recorded membership to `target`. */
function cardPlan(
  snapshot: Snapshot,
  target: Partial<PlanTarget>,
  source: Partial<WorkshopTavernApplyPlan['source']> = {},
  evidence: WorkshopTavernApplyPlan['evidence'] = [],
) {
  return currentPlan({
    kind: 'source-target', snapshotId: snapshot.snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence,
    source: {
      ...recordedMembership(snapshot),
      packages: capturedSourcePackages(snapshot), replacements: capturedSourceReplacements(snapshot),
      cardRegexes: [], primaryWorldbooks: [], ...source,
    },
    target: { packages: [], cardRegexes: [], primaryWorldbooks: [], ...target },
  });
}

/** The card's own Workshop Injection patches, each with the content it leaves. */
async function injectionReplacements(card: Card): Promise<PlanReplacement[]> {
  const injection = buildWorkshopCharacterPoolDlcRelease(card.version);
  return Promise.all(injection.entries.map(async (patch) => {
    const { target, type: kind } = patch;
    const edits = patch.type === 'regex' ? { patch: [...patch.patch] } : { textPatch: patch.textPatch };
    const result = evaluateWorkshopEntryPatch({
      original: card.originals.get(target.entryId)!, ...edits, identityPointers: workshopEntryIdentityPointers(kind),
      contentSchema: workshopPatchedEntryContentSchema(kind, 'published'),
    });
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return {
      target, kind, write: 'reconcile' as const,
      declarations: [{ packageId: injection.packageId, version: injection.version, entryId: target.entryId }],
      contentSha256: await workshopReplacementContentSha256({ target, kind, content: result.content }),
    };
  }));
}

/** The replacements that return each target of the card's Workshop Injection to its published original. */
async function injectionRestorations(card: Card, entryIds: readonly string[]): Promise<PlanReplacement[]> {
  const kinds = new Map(card.card.entries.map(entry => [entry.entryId, entry.kind]));
  return Promise.all(entryIds.map(async (entryId) => {
    const target = { packageId: 'daoyuan.core', entryId };
    const kind = kinds.get(entryId) as PlanReplacement['kind'];
    return {
      target, kind, write: 'reconcile' as const, declarations: [],
      contentSha256: await workshopReplacementContentSha256({ target, kind, content: card.originals.get(entryId) }),
    };
  }));
}

describe('Regex-only built-in DLCs of cards before 5.7.0', () => {
  it.each(['5.4.2', '5.6.0'])('installs, updates and uninstalls a package on %s with recorded membership', async (version) => {
    const { adapter, harness } = await cardHarness(version);
    const membership = { coreVersion: version, installedBuiltinDlcs: bundleIds(version) };
    const initial = await capture(harness);
    expect(initial.regexes.map(({ regex }) => regex.id)).toEqual(expect.arrayContaining(cardBundles(version).flatMap(b => b.regexIds)));

    const install = plan(initial.snapshotId);
    await apply(harness, currentPlan({ ...install, target: { ...install.target, ...membership } }), 'install_package');
    const installed = await capture(harness);
    const update = plan(installed.snapshotId, {
      version: '2.0.0', sha256: upgradedArtifactSha256, documentSha256: upgradedReleaseDocumentSha256,
    });
    await apply(harness, currentPlan({
      ...update, source: { ...update.source, ...recordedMembership(installed) }, target: { ...update.target, ...membership },
    }), 'update_package');
    expect(managedLedger(adapter)).toMatchObject({ ...membership, packages: [{ packageId, version: '2.0.0' }] });
    const updated = await capture(harness);
    const removal = removalPlan(updated.snapshotId, [packageId]);
    await apply(harness, currentPlan({
      ...removal, source: { ...removal.source, ...recordedMembership(updated) }, target: { ...removal.target, ...membership },
    }), 'uninstall_package');

    expect(managedLedger(adapter)).toMatchObject({ ...membership, packages: [] });
  });

  describe('on 5.6.0 with recorded membership', () => {
    const version = '5.6.0';
    const mvu = 'dlc:daoyuan.mvu_statusbar';

    async function recordedHarness() {
      const fixture = await cardHarness(version);
      await apply(fixture.harness, cardPlan(await capture(fixture.harness), {
        coreVersion: version, installedBuiltinDlcs: bundleIds(version),
      }), 'record_membership');
      return fixture;
    }

    /** The plan that removes the MVU status bar DLC, turning its Regex to `enabled` when given. */
    function mvuRemoval(snapshot: Snapshot, enabled?: boolean) {
      const { id, entryId } = bundleRegex(version, mvu);
      const { sourceId, regex } = snapshot.regexes.find(item => item.regex.id === id)!;
      const row = { sourceId, entryId, sourceIdentity: { id, scriptName: regex.scriptName } };
      return cardPlan(snapshot, {
        coreVersion: version, installedBuiltinDlcs: bundleIds(version).filter(item => item !== mvu),
        cardRegexes: enabled === undefined ? [] : [{ ...row, enabled }],
      }, { cardRegexes: enabled === undefined ? [] : [{ ...row, enabled: regex.enabled }] });
    }

    it('turns off the Regex of a removed Regex DLC', async () => {
      const { adapter, harness } = await recordedHarness();

      await apply(harness, mvuRemoval(await capture(harness), false), 'remove_mvu_statusbar');

      expect(adapter.state.regexes.find(regex => regex.id === bundleRegex(version, mvu).id)).toMatchObject({ enabled: false });
      expect(managedLedger(adapter)).toMatchObject({ coreVersion: version, installedBuiltinDlcs: bundleIds(version).filter(id => id !== mvu) });
    });

    it('refuses to remove a Regex DLC while its Regex stays enabled', async () => {
      const { adapter, harness } = await recordedHarness();
      const calls = adapter.calls.length;

      await expect(prepare(harness, mvuRemoval(await capture(harness)))).rejects.toThrow();

      expect(harness.emitted.at(-1)).toMatchObject({
        type: 'failure', code: 'verification-failed', diagnostic: { stage: 'target-materialization', field: 'replacements' },
      });
      expect(adapter.calls).toHaveLength(calls);
    });

    it.each([
      ['keeps', bundleIds(version)],
      ['removes', bundleIds(version).filter(id => id !== 'dlc:daoyuan.chiyu_statusbar')],
    ])('applies after the player deleted the chiyu status bar Regex when membership %s its DLC', async (_, installedBuiltinDlcs) => {
      const { adapter, harness } = await recordedHarness();
      const chiyu = bundleRegex(version, 'dlc:daoyuan.chiyu_statusbar').id;
      adapter.state = { ...adapter.state, regexes: adapter.state.regexes.filter(regex => regex.id !== chiyu) };

      await apply(harness, cardPlan(await capture(harness), { coreVersion: version, installedBuiltinDlcs }), 'record_without_chiyu');

      expect(managedLedger(adapter)).toMatchObject({ coreVersion: version, installedBuiltinDlcs });
    });
  });
});

describe('Workshop Injection recorded on 5.6.0', () => {
  const recordedVersion = '5.6.0';

  const injected = { coreVersion: recordedVersion, installedBuiltinDlcs: [...bundleIds(recordedVersion), injectionId].sort() };

  /** A session whose Ledger records the 5.6.0 card's injection beside its Regex DLCs. */
  async function injectedHarness() {
    const fixture = await cardHarness(recordedVersion);
    await apply(fixture.harness, cardPlan(await capture(fixture.harness), {
      ...injected, replacements: await injectionReplacements(fixture.card),
    }), 'install_injection');
    return fixture;
  }

  it.each([
    { keep: true, version: '5.7.0' }, { keep: true, version: '5.7.1' }, { keep: false, version: '5.7.0' },
  ])('applies injection membership (keep: $keep) after upgrading in place to $version', async ({ keep, version }) => {
    const { harness, show } = await injectedHarness();
    const upgraded = await show(version);
    const snapshot = await capture(harness);
    expect(snapshot.installation).toMatchObject({ coreVersion: recordedVersion });
    const recordedTargets = snapshot.installation!.replacements.map(({ target }) => target.entryId);

    await apply(harness, cardPlan(snapshot, {
      coreVersion: upgraded.version,
      installedBuiltinDlcs: [...bundleIds(upgraded.version), ...keep ? [injectionId] : []].sort(),
      replacements: keep ? await injectionReplacements(upgraded) : await injectionRestorations(upgraded, recordedTargets),
    }), 'upgrade_card');

    expect(managedLedger(harness.adapter)).toMatchObject({ coreVersion: upgraded.version });
    expect(managedLedger(harness.adapter).replacements.map(({ ownerVersion }) => ownerVersion))
      .toEqual(keep ? Array(10).fill(upgraded.version) : []);
  });
});

describe('Workshop Injection directories in chat', () => {
  type Bodies = Readonly<Record<number, (body: string) => string>>;

  function editPrimary(adapter: FakeAdapter, change: (entries: Card['entries']) => Card['entries']) {
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map(book => book.name === primaryBook ? { ...book, entries: change([...book.entries]) } : book),
    };
  }

  const editBodies = (adapter: FakeAdapter, bodies: Bodies) => editPrimary(adapter, entries => entries.map(entry => (
    { ...entry, content: bodies[entry.uid]?.(entry.content) ?? entry.content }
  )));

  /** Rewrites what the Workshop book records, as an earlier or interrupted installation can leave it. */
  function recordReplacements(adapter: FakeAdapter, keep: (entryId: string) => boolean) {
    const ledger = managedLedger(adapter);
    const replacements = ledger.replacements.filter(({ target }) => keep(target.entryId));
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map(book => ({ ...book, entries: book.entries.map(entry => (
        entry.name === WORKSHOP_TAVERN_LEDGER_ENTRY_NAME ? createWorkshopTavernControlEntry('ledger', entry.uid, { ...ledger, replacements }) : entry
      )) })),
    };
  }

  /** What Local Preview plans for the card's injection, whatever the Workshop book still records. */
  async function injectionPlan({ harness, card }: Awaited<ReturnType<typeof cardHarness>>, write: PlanReplacement['write'] = 'reconcile') {
    return cardPlan(await capture(harness), {
      coreVersion: card.version, installedBuiltinDlcs: [...bundleIds(card.version), injectionId].sort(),
      replacements: (await injectionReplacements(card)).map(replacement => ({ ...replacement, write })),
    });
  }

  /** What Local Preview plans for an unrelated MOD: beside the recovery, or alone once the player declined it. */
  async function modPlan({ harness, card }: Awaited<ReturnType<typeof cardHarness>>, recovery: 'accepted' | 'declined') {
    const accepted = recovery === 'accepted';
    const snapshot = await capture(harness);
    const install = plan(snapshot.snapshotId);
    return currentPlan({
      ...install, source: { ...install.source, ...recordedMembership(snapshot), replacements: capturedSourceReplacements(snapshot) },
      target: {
        ...install.target, coreVersion: card.version,
        installedBuiltinDlcs: [...bundleIds(card.version), ...accepted ? [injectionId] : []].sort(),
        replacements: accepted ? await injectionReplacements(card) : [],
      },
    });
  }

  async function installedHarness(version: string) {
    const fixture = await cardHarness(version);
    await apply(fixture.harness, await injectionPlan(fixture), 'install_injection');
    const { adapter } = fixture;
    return { ...fixture, managedName: adapter.state.bindings.additional[0]! };
  }

  type Installed = Awaited<ReturnType<typeof installedHarness>>;

  const removeWorkshopBook = (adapter: FakeAdapter, managedName: string) => {
    adapter.state = {
      ...adapter.state, bindings: { ...adapter.state.bindings, additional: [] },
      worldbooks: adapter.state.worldbooks.filter(({ name }) => name !== managedName),
    };
  };

  const read = async (adapter: FakeAdapter) => (await runPromise(readWorkshopTavernRuntimeContent(adapter))).directories;

  function filtered(directories: WorkshopDirectories) {
    return Object.entries(directories.resolutions).flatMap(([kind, { status }]) => status === 'filtered' ? [kind as WorkshopDirectory] : []);
  }

  it.each(directoryInjectionVectors)('reads $name', async ({ records, bodies = {}, expected }) => {
    const { adapter, managedName } = await installedHarness('5.7.1');
    const [controller] = directoryControllersFor('5.7.1');
    if (records === 'no-book') removeWorkshopBook(adapter, managedName);
    else if (records !== 'all') recordReplacements(adapter, entryId => records === 'one-controller-missing' && entryId !== controller!.entryId);
    editBodies(adapter, bodies);

    const directories = await read(adapter);

    expect(directories && { reason: directories.reason, recovery: directories.recovery, filtered: filtered(directories) })
      .toEqual(expected ?? undefined);
  });

  it('filters across an in-place card update before any save and keeps a MOD-edited row', async () => {
    const { adapter, show } = await installedHarness('5.7.0');
    const injectedBodies = new Map(adapter.state.worldbooks.find(({ name }) => name === primaryBook)!.entries.map(({ uid, content }) => [uid, content]));
    await show('5.7.1');
    editBodies(adapter, {
      93: () => injectedBodies.get(93)!, 155: () => injectedBodies.get(155)!,
      36: body => body.replace(/^(\s*- [^\n]*姜梦[（(：:]).*$/mu, '$1 MOD description'),
    });
    editPrimary(adapter, entries => entries.map(entry => entry.uid === 293 ? { ...entry, enabled: false } : entry));
    const updated = adapter.state;
    adapter.calls.length = 0;

    const directories = (await read(adapter))!;

    expect(directories).toMatchObject({ reason: null, recovery: null });
    expect(filtered(directories)).toEqual(['factions', 'characters', 'immortalCharacters']);
    const characters = directories.resolutions.characters as { text: string };
    expect(characters.text).toContain(' MOD description');
    expect(characters.text).not.toContain('桃幽');
    expect(adapter.calls).toEqual([]);
    expect(adapter.state).toBe(updated);
    expect(managedLedger(adapter).coreVersion).toBe('5.7.0');

    const row = updated.worldbooks[0]!.entries.find(({ uid }) => uid === 36)!.content.split('\n').find(line => line.includes('桃幽'))!;
    for (const [replacement, counts] of [['', { missingRows: 1, repeatedRows: 0 }], [`${row}\n${row}`, { missingRows: 0, repeatedRows: 1 }]] as const) {
      adapter.state = updated;
      editBodies(adapter, { 36: body => body.replace(row, replacement) });
      expect(await read(adapter)).toMatchObject({
        reason: 'rows-invalid', recovery: null,
        resolutions: { factions: { status: 'filtered' }, characters: { status: 'unfiltered', reason: 'rows-invalid', ...counts }, immortalCharacters: { status: 'filtered' } },
      });
    }
  });

  it('never filters with another character’s records when a character shares the primary book', async () => {
    const { adapter, managedName } = await installedHarness('5.7.1');
    adapter.state = { ...adapter.state, characterId: 'character-other.png', bindings: { ...adapter.state.bindings, additional: [] } };

    expect(await read(adapter)).toMatchObject({ reason: 'managed-worldbook-missing', recovery: 'record' });
    expect(adapter.state.worldbooks.map(({ name }) => name)).toContain(managedName);
  });

  it.each([
    ['unlinked', false, { reason: 'managed-worldbook-unbound', recovery: 'relink' }],
    ['one of two claimants', true, { reason: 'ownership-ambiguous', recovery: null }],
  ])('explains the directories when the Workshop book is %s, and filters again once linked', async (_, copied, expected) => {
    const { adapter, managedName } = await installedHarness('5.7.1');
    const linked = adapter.state;
    const managed = linked.worldbooks.find(({ name }) => name === managedName)!;
    adapter.state = {
      ...linked, bindings: { ...linked.bindings, additional: [] },
      worldbooks: [...linked.worldbooks, ...copied ? [{ ...managed, name: `${managedName} copy` }] : []],
    };

    await expect(read(adapter)).rejects.toMatchObject({ reason: expected.reason, directories: expected });
    const { card } = await cardHarness('5.7.1');
    editPrimary(adapter, () => card.entries);
    await expect(read(adapter)).rejects.toMatchObject({ reason: expected.reason, ...copied && { directories: undefined } });

    adapter.state = linked;
    expect(await read(adapter)).toMatchObject({ reason: null });
  });

  it.each([
    ['its Workshop book is gone', ({ adapter, managedName }: Installed) => removeWorkshopBook(adapter, managedName)],
    ['one record is missing', ({ adapter }: Installed) => recordReplacements(adapter, entryId => entryId !== directoryControllersFor('5.7.1')[0]!.entryId)],
    ['another character shares its primary book', ({ adapter }: Installed) => {
      adapter.state = { ...adapter.state, characterId: 'character-other.png', bindings: { ...adapter.state.bindings, additional: [] } };
    }],
  ])('records the injection again after a confirmed save when %s, and asks for nothing more', async (_, damage) => {
    const fixture = await installedHarness('5.7.1');
    const { adapter } = fixture;
    editPrimary(adapter, entries => entries.map(entry => entry.uid === 293 ? { ...entry, enabled: false } : entry));
    damage(fixture);
    const harness = fixture.open();
    const { regexes, worldbooks, characterId } = adapter.state;
    expect(await read(adapter)).toMatchObject({ recovery: 'record' });

    await apply(harness, await injectionPlan({ ...fixture, harness }), 'confirmed_recovery');

    const directories = (await read(adapter))!;
    expect(directories).toMatchObject({ reason: null, recovery: null });
    expect(filtered(directories)).toEqual(['factions', 'characters', 'immortalCharacters']);
    expect((directories.resolutions.characters as { text: string }).text).not.toContain('桃幽');
    expect((await capture(harness)).installation!.replacements).toHaveLength(10);
    // The injected content already stood in the card, so only Workshop's own book is written.
    expect(adapter.state.regexes).toEqual(regexes);
    expect(adapter.state.worldbooks[0]).toEqual(worldbooks[0]);
    if (characterId === 'character-other.png') expect(adapter.state.worldbooks).toEqual(expect.arrayContaining([...worldbooks]));
  });

  it('leaves the shared primary book to the other character when a MOD is saved without the declined recovery', async () => {
    const fixture = await installedHarness('5.7.1');
    const { adapter, managedName } = fixture;
    const installed = adapter.state;
    adapter.state = { ...installed, characterId: 'character-other.png', bindings: { ...installed.bindings, additional: [] } };
    const harness = fixture.open();

    await apply(harness, await modPlan({ ...fixture, harness }, 'declined'), 'mod_without_recovery');

    expect((await capture(harness)).installation).toMatchObject({ packages: [{ packageId }], replacements: [] });
    expect(adapter.state.regexes).toEqual(installed.regexes);
    expect(adapter.state.worldbooks[0]).toEqual(installed.worldbooks[0]);
    expect(await read(adapter)).toMatchObject({ reason: 'injection-unrecorded', recovery: 'record' });
    adapter.state = { ...adapter.state, characterId: installed.characterId, bindings: { ...installed.bindings, additional: [managedName] } };
    expect(filtered((await read(adapter))!)).toEqual(['factions', 'characters', 'immortalCharacters']);
  });

  it.each([93, 155])('keeps both controllers when a MOD save completes the missing record of UID %s', async (uid) => {
    const fixture = await installedHarness('5.7.0');
    const { adapter, card } = fixture;
    const missing = card.card.entries.find(({ sourceBinding }) => sourceBinding.sourceId === uid)!.entryId;
    recordReplacements(adapter, entryId => entryId !== missing);
    const { regexes, worldbooks } = adapter.state;
    const harness = fixture.open();

    await apply(harness, await modPlan({ ...fixture, harness }, 'accepted'), 'mod_with_missing_record');

    expect(managedLedger(adapter)).toMatchObject({ packages: [{ packageId }] });
    expect(managedLedger(adapter).replacements).toHaveLength(10);
    expect(adapter.state.regexes).toEqual(regexes);
    expect(adapter.state.worldbooks[0]).toEqual(worldbooks[0]);
    expect(filtered((await read(adapter))!)).toEqual(['factions', 'characters', 'immortalCharacters']);
  });

  it('still explains the directories after a recovery save fails, until a later save completes it', async () => {
    const fixture = await installedHarness('5.7.1');
    const { adapter, harness } = fixture;
    removeWorkshopBook(adapter, fixture.managedName);
    adapter.failRebind = true;
    const { previewId } = await prepare(harness, await injectionPlan(fixture));
    await harness.send(applyPreparedMessage(previewId, 'interrupted_recovery'));
    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', partial: true });
    await expect(read(adapter)).rejects.toMatchObject({ directories: { reason: 'managed-worldbook-unbound', recovery: 'relink' } });

    adapter.failRebind = false;
    const retried = fixture.open();
    await apply(retried, await injectionPlan({ ...fixture, harness: retried }), 'completed_recovery');
    expect(await read(adapter)).toMatchObject({ reason: null, recovery: null });
  });

  it('saves again once a confirmed plan restores what importing the same card reset', async () => {
    const fixture = await installedHarness('5.7.1');
    const { adapter, harness, show } = fixture;
    const injected = adapter.state;
    await show('5.7.1');
    const note = (entries: Card['entries']) => entries.map(entry => entry.uid === 293 ? { ...entry, enabled: false, content: 'Local note' } : entry);
    editPrimary(adapter, note);
    expect(await read(adapter)).toMatchObject({ reason: 'controller-original', recovery: 'restore' });
    await expect(injectionPlan(fixture).then(value => prepare(harness, value))).rejects.toThrow();

    await apply(harness, await injectionPlan(fixture, 'restore'), 'restore_reset');

    expect(adapter.state.regexes).toEqual(injected.regexes);
    expect(adapter.state.worldbooks.find(({ name }) => name === primaryBook)!.entries)
      .toEqual(note([...injected.worldbooks.find(({ name }) => name === primaryBook)!.entries]));
    const directories = (await read(adapter))!;
    expect(filtered(directories)).toEqual(['factions', 'characters', 'immortalCharacters']);
    expect((directories.resolutions.characters as { text: string }).text).not.toContain('桃幽');
    await apply(harness, await injectionPlan(fixture), 'save_after_restore');
  });
});

describe('A renamed card with membership recorded on 5.6.0', () => {
  it('verifies a package removal against the card the Ledger names and keeps that membership', async () => {
    const version = '5.6.0';
    const membership = { coreVersion: version, installedBuiltinDlcs: bundleIds(version) };
    const { adapter, harness } = await cardHarness(version);
    const install = plan((await capture(harness)).snapshotId);
    await apply(harness, currentPlan({ ...install, target: { ...install.target, ...membership } }), 'install_package');
    adapter.state = { ...adapter.state, cardName: 'Renamed card' };
    const renamed = await capture(harness);
    const removal = removalPlan(renamed.snapshotId, [packageId]);

    await apply(harness, currentPlan({ ...removal, source: { ...removal.source, ...recordedMembership(renamed) } }), 'remove_after_rename');

    // The verifier checks retained releases' card relations against this target.
    expect(harness.verify.mock.calls.at(-1)![0].plan.target).toMatchObject(membership);
    expect(managedLedger(adapter)).toMatchObject({ ...membership, packages: [] });
  });
  it('removes a package and keeps the recorded Workshop Injection patches untouched', async () => {
    const version = '5.6.0';
    const membership = { coreVersion: version, installedBuiltinDlcs: [...bundleIds(version), injectionId].sort() };
    const { adapter, harness, card } = await cardHarness(version);
    const install = plan((await capture(harness)).snapshotId);
    await apply(harness, currentPlan({
      ...install, target: { ...install.target, ...membership, replacements: await injectionReplacements(card) },
    }), 'install_with_injection');
    const recorded = managedLedger(adapter).replacements;
    adapter.state = { ...adapter.state, cardName: 'Renamed card' };
    const renamed = await capture(harness);
    const removal = removalPlan(renamed.snapshotId, [packageId]);

    await apply(harness, currentPlan({ ...removal, source: {
      ...removal.source, ...recordedMembership(renamed), replacements: capturedSourceReplacements(renamed),
    } }), 'remove_injected_after_rename');

    expect(managedLedger(adapter)).toMatchObject({ ...membership, packages: [] });
    expect(managedLedger(adapter).replacements).toEqual(expect.arrayContaining(recorded));
  });
});

describe('Replacement images on core-owned entries', () => {
  const image = { url: 'https://images.example/core-entry.webp', theme: 'default', tags: [] };

  it.each([
    ['5.6.0', 'daoyuan.worldbook.苏千媚'],
    ['5.7.0', 'daoyuan.worldbook.苏千媚'],
    ['5.6.0', 'daoyuan.character.金玉满'],
  ])('publishes images a replacement adds on %s to %s', async (version, entryId) => {
    const { adapter, harness, card } = await cardHarness(version);
    const target = { packageId: 'daoyuan.core', entryId };
    const definition = card.card.entries.find(entry => entry.entryId === entryId)!;
    const kind = definition.kind as 'worldbook' | 'character';
    const original = workshopPatchedEntryContentSchema(kind, 'published').parse(card.originals.get(entryId));
    const provider = fixtureRelease('1.0.0', 'a'.repeat(64), 'b'.repeat(64));
    const patchId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
    registerSignedPatch(planRelease(provider), { entryId: patchId, target, kind, patch: [{ op: 'add', path: '/images/-', value: image }] });
    const selected = cardPlan(await capture(harness), {
      coreVersion: version, installedBuiltinDlcs: bundleIds(version),
      packages: [{ release: planRelease(provider), installationOwnership: 'manual', entries: [], contentVersion: 4 }],
      replacements: [{
        target, kind, write: 'reconcile', declarations: [{ packageId: provider.packageId, version: provider.version, entryId: patchId }],
        contentSha256: await workshopReplacementContentSha256({ target, kind, content: { ...original, images: [...original.images, image] } }),
      }],
    }, {}, [provider]);

    await apply(harness, selected, 'add_core_image');

    const { entities, builtins } = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    const { images } = createWorkshopContentRuntime().replaceContent(entities, 'https://workshop.example', builtins);
    expect(images).toMatchObject({ status: 'available', value: { data: { entities: {
      [workshopWorldbookTitle(definition.sourceBinding.sourceName)]: { images: [image] },
    } } } });
  });
});
