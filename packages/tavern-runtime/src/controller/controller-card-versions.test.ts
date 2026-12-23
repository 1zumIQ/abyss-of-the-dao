import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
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
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import { projectWorkshopDymodRegexToTavernV2, projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import {
  apply, capture, capturedSourcePackages, capturedSourceReplacements, createHarness, currentPlan, fixtureRelease, indexSha256,
  managedLedger, packageId, plan, planRelease, prepare, recordedMembership, registerSignedPatch, removalPlan,
  resetControllerFixtures, upgradedArtifactSha256, upgradedReleaseDocumentSha256,
} from './__fixtures__/controller';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import type { WorkshopTavernPinnedCard } from './bundle-bindings';
import { readWorkshopTavernRuntimeContent } from './inventory';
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
  const harness = createHarness(adapter, {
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
  return { adapter, harness, card, show };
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
