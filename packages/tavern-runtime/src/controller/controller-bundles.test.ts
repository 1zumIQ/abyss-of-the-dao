import { buildWorkshopBundleReleases } from '@daoyuan/card-data/bundle-releases';
import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { bundleEntryId, bundleOwner, BUNDLE_CORE_VERSION } from '@daoyuan/content/workshop-identity';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { evaluateWorkshopEntryPatch } from '@daoyuan/domain/entry-patch';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import { projectWorkshopDymodRegexToTavernV2, projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';
import type { WorkshopDymodVerifiedReleaseEntry } from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';
import { expect, it } from 'vitest';

import {
  apply, capture, capturedSourcePackages, capturedSourceReplacements, createHarness, currentPlan,
  fixtureRelease, indexSha256, managedLedger, planRelease, prepare, registerSignedPatch, resetControllerFixtures,
  verifiedTransportFor,
} from './__fixtures__/controller';
import { createWorkshopContentRuntime } from '../runtime/content';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import { readWorkshopTavernRuntimeContent } from './inventory';

async function bundleHarness() {
  resetControllerFixtures();
  const core = await loadVerifiedCardCoreSnapshot(BUNDLE_CORE_VERSION);
  const source = await readRegisteredCardSourceFile(BUNDLE_CORE_VERSION);
  const published = await buildRegisteredCardOriginalsDocument(BUNDLE_CORE_VERSION, source);
  const document = decodeCardOriginalsDocument(published.json);
  const bundles = buildWorkshopBundleReleases(core, document);
  const injection = buildWorkshopCharacterPoolDlcRelease(BUNDLE_CORE_VERSION);
  const releases = [injection, ...bundles].map(({ packageId, version }, index) => ({
    ...fixtureRelease(version, String(index + 1).repeat(64), (index + 5).toString(16).padStart(64, '0')), packageId,
  }));
  const originals = new Map(Object.entries(document.originals).flatMap(([id, entry]) =>
    entry.status === 'available' ? [[id, entry.content] as const] : []));
  const bundleIds = new Set(bundles.flatMap(pkg => Object.values(pkg.bindings).map(binding => binding.uid)));
  const primary = core.card.entries.flatMap(({ entryId, kind, sourceBinding, defaultEnabled }) => {
    if (sourceBinding.sourceType !== 'worldbook' || (kind !== 'worldbook' && kind !== 'character')) return [];
    const uid = sourceBinding.sourceId;
    if (!bundleIds.has(uid) && ![5, 24, 36, 93, 155].includes(uid)) return [];
    const { worldbook } = workshopPatchedEntryContentSchema(kind, 'published').parse(originals.get(entryId));
    const name = sourceBinding.sourceName + ([293, 36, 93].includes(uid) ? '\nLocal note' : '');
    return [{ ...projectWorkshopDymodWorldbookToTavernV2(worldbook, name, defaultEnabled), uid }];
  });
  const regexes = injection.entries.filter(entry => entry.type === 'regex').map(({ target }) => {
    const original = workshopPatchedEntryContentSchema('regex', 'published').parse(originals.get(target.entryId));
    return projectWorkshopDymodRegexToTavernV2(original, original.scriptName, original.id, !original.disabled);
  });
  // A local edit without any recorded provider must survive uninstall and reinstall.
  const modified = primary.map(entry => entry.uid === 293 ? { ...entry, content: 'Local edit' } : entry);
  const adapter = new FakeAdapter();
  const name = 'Bound 5.7.0';
  adapter.state = {
    ...adapter.state, cardName: core.card.source.formalName, bindings: { primary: name, additional: [] },
    worldbooks: [{ name, entries: modified }], regexes,
  };
  const harness = createHarness(adapter, {
    coreCardSource: { resolve: () => Effect.succeed({ ...core.card, originals }) },
  });
  harness.verify.mockImplementation(async ({ plan, artifacts }) => {
    const transport = verifiedTransportFor(plan, artifacts);
    return {
      ...transport,
      materials: transport.materials.map(material => {
        const bundle = bundles.find(pkg => pkg.packageId === material.release.packageId);
        if (!bundle) return material;
        const entries = Object.entries(bundle.entries).map(([entryId, entry]): WorkshopDymodVerifiedReleaseEntry => {
          if (!('content' in entry) || (entry.type !== 'character' && entry.type !== 'worldbook')) throw new Error('Unexpected addition');
          return { entryId, kind: entry.type, content: entry.content, defaultEnabled: entry.defaultEnabled };
        });
        return { ...material, entries };
      }),
    };
  });
  return { harness, adapter, name, primary, modified, bundles, injection, releases, originals, bundleIds };
}

async function injectionPatches({ injection, releases, originals }: Awaited<ReturnType<typeof bundleHarness>>) {
  const expectedControllers = new Map<number, string>();
  const replacements = await Promise.all(injection.entries.map(async (patch, index) => {
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab' + index;
    const { target, type: kind } = patch;
    const edits = patch.type === 'regex' ? { patch: [...patch.patch] } : { textPatch: patch.textPatch };
    registerSignedPatch(planRelease(releases[0]!), { entryId, kind, target, ...edits });
    const result = evaluateWorkshopEntryPatch({
      original: originals.get(target.entryId)!, ...edits, identityPointers: workshopEntryIdentityPointers(kind),
      contentSchema: workshopPatchedEntryContentSchema(kind, 'published'),
    });
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    if (kind === 'worldbook') {
      const { worldbook } = workshopPatchedEntryContentSchema(kind, 'published').parse(result.content);
      expectedControllers.set(worldbook.id, worldbook.content);
    }
    return {
      target, kind, declarations: [{ packageId: injection.packageId, version: injection.version, entryId }],
      contentSha256: await workshopReplacementContentSha256({ target, kind, content: result.content }), write: 'reconcile',
    };
  }));

  return { replacements, expectedControllers };
}

it('applies the unified injection to the original 5.7.0 bindings across removal and reinstall of every bundle', async () => {
  const fixture = await bundleHarness();
  const { harness, adapter, name, primary, modified, bundles, injection, releases, bundleIds } = fixture;
  const { replacements, expectedControllers } = await injectionPatches(fixture);
  const initial = await capture(harness);
  expect(initial.installation).toBeNull();
  expect(adapter.calls).toEqual([]);
  for (const installed of [false, true]) {
    const snapshot = installed ? await capture(harness) : initial;
    const switches = snapshot.worldbookEntries.filter(({ entry }) => bundleIds.has(entry.uid));
    const evidence = installed ? releases : releases.slice(0, 1);
    const plan = currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence,
      source: {
        packages: capturedSourcePackages(snapshot).map(pkg => ({ ...pkg, contentVersion: injection.contentVersion })),
        replacements: capturedSourceReplacements(snapshot), cardRegexes: [],
        primaryWorldbooks: switches.map(({ sourceId, entry }) => ({ sourceId, enabled: entry.enabled })),
      },
      target: {
        coreVersion: BUNDLE_CORE_VERSION, replacements, cardRegexes: [],
        primaryWorldbooks: switches.map(({ sourceId }) => ({ sourceId, enabled: installed })),
        packages: evidence.map(identity => ({
          release: planRelease(identity), installationOwnership: 'manual', entries: [],
          contentVersion: bundles.find(pkg => pkg.packageId === identity.packageId)?.contentVersion ?? injection.contentVersion,
        })),
      },
    });
    if (!installed) {
      await expect(prepare(harness, {
        ...plan,
        source: { ...plan.source, primaryWorldbooks: [] },
        target: { ...plan.target, primaryWorldbooks: [] },
      })).rejects.toThrow();
      expect(adapter.calls).toEqual([]);
    }
    await apply(harness, plan, installed ? 'install_all_bundles' : 'remove_all_bundles');
    const ledger = managedLedger(adapter);
    expect(ledger.bundlesKnown).toBe(true);
    expect(ledger.packages.map(pkg => pkg.packageId)).toEqual(evidence.map(pkg => pkg.packageId));
    expect(ledger.replacements).toHaveLength(10);
    const book = adapter.state.worldbooks.find(item => item.name === name)!;
    expect(book.entries).toEqual(modified.map(entry => {
      const content = expectedControllers.get(entry.uid);
      if (content !== undefined) return { ...entry, content };
      return bundleIds.has(entry.uid) ? { ...entry, enabled: installed } : entry;
    }));
    const runtime = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    expect(runtime.entities).toEqual([]);
    expect([...bundleIds].filter(uid => runtime.builtins.has(uid))).toHaveLength(installed ? bundleIds.size : 0);
    if (installed) {
      expect(runtime.directories?.immortalCharacters).toEqual(primary.find(entry => entry.uid === 5)!.content);
      expect(runtime.directories?.characters).toEqual(primary.find(entry => entry.uid === 36)!.content);
      expect(runtime.directories?.factions).toEqual(primary.find(entry => entry.uid === 24)!.content);
    } else {
      expect(runtime.directories?.immortalCharacters).toContain('玖柒');
      expect(runtime.directories?.immortalCharacters).not.toMatch(/南可熙|李未晞|檀虹羽/u);
      expect(runtime.directories?.characters).toContain('广寒宫');
      expect(runtime.directories?.characters).not.toMatch(/桃幽|万金柝|金玉满|公孙清|顶尖商会势力关键人物|苏半夏|洛挽心|叶云娇|白祈昼/u);
      expect(runtime.directories?.factions).toContain('，暗藏斩仙盟反抗势力');
      expect(runtime.directories?.factions).not.toMatch(/- (桃花宗|星道宗|万宝楼|黑金阁):/u);
    }
  }
});

it('restores a signed Character body and clears its portrait when its provider and bundled owner leave together', async () => {
  const { harness, adapter, name, primary, bundles, releases } = await bundleHarness();
  const owner = bundleOwner(BUNDLE_CORE_VERSION, 293)!;
  const target = { packageId: owner.packageId, entryId: bundleEntryId(293) };
  const entry = bundles.find(bundle => bundle.packageId === target.packageId)!.entries[target.entryId]!;
  if (!('content' in entry) || entry.type !== 'character') throw new Error('Expected a bundled Character');
  const original = entry.content;
  const image = { url: 'https://images.example/taoyou.webp', theme: 'default', tags: [] };
  const provider = fixtureRelease('1.0.0', 'a'.repeat(64), 'b'.repeat(64));
  const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
  registerSignedPatch(planRelease(provider), {
    entryId, target, kind: 'character',
    patch: [
      { op: 'replace', path: '/worldbook/content', value: 'Provider body' },
      { op: 'add', path: '/images/-', value: image },
    ],
  });
  const runtime = createWorkshopContentRuntime();
  const evidence = releases.slice(1);
  for (const installing of [true, false]) {
    const snapshot = await capture(harness);
    const selected = installing ? [...evidence, provider] : evidence.filter(item => item.packageId !== owner.packageId);
    const changes = installing ? [] : snapshot.worldbookEntries.filter(({ entry }) => owner.uids.includes(entry.uid));
    const content = installing
      ? { ...original, worldbook: { ...original.worldbook, content: 'Provider body' }, images: [...original.images, image] }
      : original;
    const plan = currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 },
      evidence: installing ? selected : evidence,
      source: {
        packages: capturedSourcePackages(snapshot), replacements: capturedSourceReplacements(snapshot),
        cardRegexes: [], primaryWorldbooks: changes.map(({ sourceId, entry }) => ({ sourceId, enabled: entry.enabled })),
      },
      target: {
        cardRegexes: [], primaryWorldbooks: changes.map(({ sourceId }) => ({ sourceId, enabled: false })),
        packages: selected.map(identity => ({
          release: planRelease(identity), installationOwnership: 'manual', entries: [],
          contentVersion: bundles.find(pkg => pkg.packageId === identity.packageId)?.contentVersion ?? 4,
        })),
        replacements: [{
          target, kind: 'character', write: 'reconcile',
          declarations: installing ? [{ packageId: provider.packageId, version: provider.version, entryId }] : [],
          contentSha256: await workshopReplacementContentSha256({ target, kind: 'character', content }),
        }],
      },
    });
    await apply(harness, plan, installing ? 'add_portrait' : 'remove_portrait_and_owner');
    const readback = await capture(harness);
    expect(readback.installation?.replacements).toHaveLength(installing ? 1 : 0);
    const book = adapter.state.worldbooks.find(item => item.name === name)!;
    expect(book.entries.filter(item => item.uid === 293)).toEqual([{
      ...primary.find(item => item.uid === 293)!, content: content.worldbook.content, enabled: installing,
    }]);
    const { entities, builtins } = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    const { images } = runtime.replaceContent(entities, 'https://workshop.example', builtins);
    if (installing) {
      expect(images).toMatchObject({ status: 'available', value: { data: { entities: {
        [original.displayName]: { images: [image] },
      } } } });
    } else {
      expect(images.status).toBe('empty');
      expect(readback.installation?.packages.map(pkg => pkg.packageId)).toEqual(selected.map(pkg => pkg.packageId));
    }
  }
});

it('checks retained local directories but accepts a provider removal that restores the readable original', async () => {
  const fixture = await bundleHarness();
  const { adapter, harness, name, bundles, releases, injection, originals } = fixture;
  const { replacements } = await injectionPatches(fixture);
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.玄天界主要势力与组织' };
  const original = workshopPatchedEntryContentSchema('worldbook', 'published').parse(originals.get(target.entryId));
  const content = { ...original, worldbook: { ...original.worldbook, content: original.worldbook.content + '\nProvider note' } };
  const provider = fixtureRelease('1.0.0', 'a'.repeat(64), 'b'.repeat(64));
  const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
  registerSignedPatch(planRelease(provider), {
    entryId, target, kind: 'worldbook', patch: [{ op: 'replace', path: '/worldbook/content', value: content.worldbook.content }],
  });
  async function proposal(keep: boolean) {
    const snapshot = await capture(harness);
    const evidence = [...releases, provider];
    const version = (id: string) => bundles.find(pkg => pkg.packageId === id)?.contentVersion
      ?? (id === injection.packageId ? injection.contentVersion : 4);
    return currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence,
      source: {
        packages: capturedSourcePackages(snapshot).map(pkg => ({ ...pkg, contentVersion: version(pkg.release.packageId) })),
        replacements: capturedSourceReplacements(snapshot), cardRegexes: [], primaryWorldbooks: [],
      },
      target: {
        coreVersion: BUNDLE_CORE_VERSION, cardRegexes: [], primaryWorldbooks: [],
        packages: (keep ? evidence : releases).map(identity => ({
          release: planRelease(identity), installationOwnership: 'manual', entries: [], contentVersion: version(identity.packageId),
        })),
        replacements: [...replacements, {
          target, kind: 'worldbook', write: 'reconcile',
          declarations: keep ? [{ packageId: provider.packageId, version: provider.version, entryId }] : [],
          contentSha256: await workshopReplacementContentSha256({ target, kind: 'worldbook', content: keep ? content : original }),
        }],
      },
    });
  }
  await apply(harness, await proposal(true), 'install_directory_provider');
  const installed = adapter.state;
  for (const uid of [5, 36, 93, 155, null]) {
    adapter.state = {
      ...installed,
      regexes: installed.regexes.map((regex, i) => uid === null && i === 0 ? { ...regex, replaceString: 'Local' } : regex),
      worldbooks: installed.worldbooks.map(book => book.name !== name ? book : {
        ...book, entries: book.entries.map(entry => entry.uid === uid ? { ...entry, content: 'Local' } : entry),
      }),
    };
    await expect(prepare(harness, await proposal(true))).rejects.toThrow();
    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', diagnostic: { reason: 'replacement-patch-invalid' },
    });
  }
  adapter.state = {
    ...installed,
    worldbooks: installed.worldbooks.map(book => book.name !== name ? book : {
      ...book, entries: book.entries.map(entry => entry.uid === 24 ? { ...entry, content: 'Missing anchors' } : entry),
    }),
  };
  await expect(prepare(harness, await proposal(true))).rejects.toThrow();
  expect(harness.emitted.at(-1)).toMatchObject({
    type: 'failure', diagnostic: { reason: 'replacement-patch-invalid', entryId: target.entryId },
  });
  await apply(harness, await proposal(false), 'remove_directory_provider');
  expect((await runPromise(readWorkshopTavernRuntimeContent(adapter))).directories?.factions).toBe(original.worldbook.content);
});
