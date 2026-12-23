import { installedInjectionEdits } from '@daoyuan/rules/tavern-apply/vectors';
import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { bundleOwnerByEntryId, builtinDlcs, BUNDLE_CORE_VERSION } from '@daoyuan/content/workshop-identity';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { evaluateWorkshopEntryPatch } from '@daoyuan/domain/entry-patch';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import { projectWorkshopDymodRegexToTavernV2, projectWorkshopDymodWorldbookToTavernV2 } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { expect, it } from 'vitest';

import {
  apply, applyOutdated, capture, capturedSourcePackages, capturedSourceReplacements, createHarness, currentPlan, failureReports,
  fixtureRelease, indexSha256, managedLedger, packageId, plan, planRelease, prepare, recordedMembership, registerSignedPatch, removalPlan, resetControllerFixtures,
} from './__fixtures__/controller';
import { createWorkshopContentRuntime } from '../runtime/content';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import { readWorkshopTavernRuntimeContent, type WorkshopDirectories, type WorkshopTavernRuntimeContent } from './inventory';

/** The filtered text, or the reason the original directory shows. */
function directoryText({ directories }: WorkshopTavernRuntimeContent, kind: keyof Extract<WorkshopDirectories, { status: 'injected' }>['resolutions']) {
  if (directories?.status !== 'injected') return directories?.reason;
  const resolution = directories.resolutions[kind];
  return resolution.status === 'filtered' ? resolution.text : resolution.reason;
}

async function bundleHarness(useDefaults = false) {
  resetControllerFixtures();
  const core = await loadVerifiedCardCoreSnapshot(BUNDLE_CORE_VERSION);
  const source = await readRegisteredCardSourceFile(BUNDLE_CORE_VERSION);
  const published = await buildRegisteredCardOriginalsDocument(BUNDLE_CORE_VERSION, source);
  const document = decodeCardOriginalsDocument(published.json);
  const installedIds = builtinDlcs.map(({ packageId }) => packageId).sort();
  const injection = buildWorkshopCharacterPoolDlcRelease(BUNDLE_CORE_VERSION);
  const originals = new Map(Object.entries(document.originals).flatMap(([id, entry]) =>
    entry.status === 'available' ? [[id, entry.content] as const] : []));
  const bundleIds = new Set(builtinDlcs.flatMap(pkg => pkg.uids));
  const primary = core.card.entries.flatMap(({ entryId, kind, sourceBinding, defaultEnabled }) => {
    if (sourceBinding.sourceType !== 'worldbook' || (kind !== 'worldbook' && kind !== 'character')) return [];
    const uid = sourceBinding.sourceId;
    if (!bundleIds.has(uid) && ![5, 24, 36, 93, 155].includes(uid)) return [];
    const { worldbook } = workshopPatchedEntryContentSchema(kind, 'published').parse(originals.get(entryId));
    const name = sourceBinding.sourceName + ([293, 36, 93].includes(uid) ? '\nLocal note' : '');
    return [{ ...projectWorkshopDymodWorldbookToTavernV2(worldbook, name, defaultEnabled), uid }];
  });
  const regexIds = new Set(builtinDlcs.flatMap(bundle => bundle.regexIds));
  const regexMembers = new Map(core.card.entries.flatMap(({ sourceBinding, entryId, defaultEnabled }) =>
    sourceBinding.sourceType === 'regex' && regexIds.has(sourceBinding.sourceId)
      ? [[sourceBinding.sourceId, { entryId, defaultEnabled }] as const] : []));
  const regexes = [...injection.entries.filter(entry => entry.type === 'regex').map(entry => entry.target), ...regexMembers.values()].map(({ entryId }) => {
    const original = workshopPatchedEntryContentSchema('regex', 'published').parse(originals.get(entryId));
    const enabled = !original.disabled && (useDefaults || !regexIds.has(original.id));
    return projectWorkshopDymodRegexToTavernV2(original, original.scriptName, original.id, enabled);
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
    coreCardSource: { resolve: () => Effect.succeed({ ...core.card, originals: { status: 'loaded', originals } }) },
  });
  return { harness, adapter, name, primary, modified, installedIds, injection, originals, bundleIds, regexMembers };
}

async function injectionPatches({ injection, originals }: Awaited<ReturnType<typeof bundleHarness>>) {
  const expectedControllers = new Map<number, string>();
  const replacements = await Promise.all(injection.entries.map(async (patch) => {
    const entryId = patch.target.entryId;
    const { target, type: kind } = patch;
    const edits = patch.type === 'regex' ? { patch: [...patch.patch] } : { textPatch: patch.textPatch };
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
  const fixture = await bundleHarness(true);
  const { harness, adapter, name, primary, modified, installedIds, injection, bundleIds } = fixture;
  const { replacements, expectedControllers } = await injectionPatches(fixture);
  const initial = await capture(harness);
  expect(initial.installation).toBeNull();
  expect(adapter.calls).toEqual([]);
  for (const installed of [false, true]) {
    const snapshot = installed ? await capture(harness) : initial;
    const switches = snapshot.worldbookEntries.filter(({ entry }) => bundleIds.has(entry.uid));
    const cardRegexes = snapshot.regexes.flatMap(({ sourceId, regex }) => {
      const member = fixture.regexMembers.get(regex.id);
      if (!member?.defaultEnabled) return [];
      return [{ sourceId, entryId: member.entryId, sourceIdentity: { id: regex.id, scriptName: regex.scriptName }, enabled: regex.enabled }];
    });
    const membership = [...installed ? installedIds : [], injection.packageId].sort();
    const plan = currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
      source: {
        ...recordedMembership(snapshot),
        packages: capturedSourcePackages(snapshot).map(pkg => ({ ...pkg, contentVersion: injection.contentVersion })),
        replacements: capturedSourceReplacements(snapshot), cardRegexes,
        primaryWorldbooks: switches.map(({ sourceId, entry }) => ({ sourceId, enabled: entry.enabled })),
      },
      target: {
        coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs: membership, replacements,
        cardRegexes: cardRegexes.map(row => ({ ...row, enabled: installed })),
        primaryWorldbooks: switches.map(({ sourceId }) => ({ sourceId, enabled: installed })),
        packages: [],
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
    expect(ledger.installedBuiltinDlcs).toEqual(membership);
    expect(ledger.packages).toEqual([]);
    expect(ledger.replacements).toHaveLength(10);
    const book = adapter.state.worldbooks.find(item => item.name === name)!;
    expect(book.entries).toEqual(modified.map(entry => {
      const content = expectedControllers.get(entry.uid);
      if (content !== undefined) return { ...entry, content };
      return bundleIds.has(entry.uid) ? { ...entry, enabled: installed } : entry;
    }));
    for (const [id, member] of fixture.regexMembers) {
      expect(adapter.state.regexes.find(regex => regex.id === id)?.enabled).toBe(installed && member.defaultEnabled);
    }
    const runtime = await runPromise(readWorkshopTavernRuntimeContent(adapter));
    expect(runtime.entities).toEqual([]);
    expect([...bundleIds].filter(uid => runtime.builtins.has(uid))).toHaveLength(installed ? bundleIds.size : 0);
    if (installed) {
      expect(directoryText(runtime, 'immortalCharacters')).toEqual(primary.find(entry => entry.uid === 5)!.content);
      expect(directoryText(runtime, 'characters')).toEqual(primary.find(entry => entry.uid === 36)!.content);
      expect(directoryText(runtime, 'factions')).toEqual(primary.find(entry => entry.uid === 24)!.content);
    } else {
      expect(directoryText(runtime, 'immortalCharacters')).toContain('玖柒');
      expect(directoryText(runtime, 'immortalCharacters')).not.toMatch(/南可熙|李未晞|檀虹羽/u);
      expect(directoryText(runtime, 'characters')).toContain('广寒宫');
      expect(directoryText(runtime, 'characters')).not.toMatch(/桃幽|万金柝|金玉满|公孙清|顶尖商会势力关键人物|苏半夏|洛挽心|叶云娇|白祈昼/u);
      expect(directoryText(runtime, 'factions')).toContain('，暗藏斩仙盟反抗势力');
      expect(directoryText(runtime, 'factions')).not.toMatch(/- (桃花宗|星道宗|万宝楼|黑金阁):/u);
    }
  }
});

async function disabledBundleHarness() {
  const { adapter, harness, installedIds, bundleIds } = await bundleHarness();
  adapter.state = {
    ...adapter.state,
    worldbooks: adapter.state.worldbooks.map(book => ({
      ...book, entries: book.entries.map(entry => bundleIds.has(entry.uid) ? { ...entry, enabled: false } : entry),
    })),
  };
  return { adapter, harness, installedIds };
}

it.each([0, 1])('preserves %i selected DLCs when removing a package after a card rename', async count => {
  const { adapter, harness, installedIds } = await disabledBundleHarness();
  const installedBuiltinDlcs = installedIds.slice(0, count);
  const install = plan((await capture(harness)).snapshotId);
  await apply(harness, currentPlan({
    ...install,
    target: { ...install.target, coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs },
  }), 'install_before_rename');

  adapter.state = {
    ...adapter.state, cardName: 'Renamed card',
    worldbooks: adapter.state.worldbooks.map(book => ({
      ...book, entries: book.entries.filter(entry => !entry.name.startsWith('[MOD]')),
    })),
  };
  const snapshot = await capture(harness);
  const remove = removalPlan(snapshot.snapshotId, [packageId]);
  expect(remove.source.packages).toEqual([]);
  await apply(harness, currentPlan({
    ...remove,
    source: { ...remove.source, ...recordedMembership(snapshot) },
  }), 'remove_after_rename', []);
  expect((await capture(createHarness(adapter))).installation).toMatchObject({ packages: [], installedBuiltinDlcs });
});

it('records a membership-only removal and rejects a stale claim even when all native switches are off', async () => {
  const { harness, installedIds } = await disabledBundleHarness();
  const side = { packages: [], primaryWorldbooks: [], cardRegexes: [] };
  const proposal = async (source: string[] | undefined, installedBuiltinDlcs: string[]) => currentPlan({
    kind: 'source-target', snapshotId: (await capture(harness)).snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
    source: { ...side, ...(source && { installedBuiltinDlcs: source, coreVersion: BUNDLE_CORE_VERSION }) },
    target: { ...side, coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs },
  });
  await apply(harness, await proposal(undefined, installedIds), 'record_disabled_bundles');
  await expect(prepare(harness, await proposal([], []))).rejects.toThrow();
  await apply(harness, await proposal(installedIds, []), 'remove_disabled_bundles');
  expect((await capture(harness)).installation?.installedBuiltinDlcs).toEqual([]);
});

it('restores a signed Character body and clears its portrait when its provider and bundled owner leave together', async () => {
  const { harness, adapter, name, primary, installedIds, originals } = await bundleHarness();
  const characterId = 'daoyuan.character.桃幽';
  const owner = bundleOwnerByEntryId(BUNDLE_CORE_VERSION, characterId)!;
  const target = { packageId: owner.packageId, entryId: characterId };
  const original = workshopPatchedEntryContentSchema('character', 'published').parse(originals.get(target.entryId));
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
  for (const installing of [true, false]) {
    const snapshot = await capture(harness);
    const selected = installing ? [provider] : [];
    const changes = installing ? [] : snapshot.worldbookEntries.filter(({ entry }) => owner.uids.includes(entry.uid));
    const content = installing
      ? { ...original, worldbook: { ...original.worldbook, content: 'Provider body' }, images: [...original.images, image] }
      : original;
    const plan = currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 },
      evidence: selected,
      source: {
        ...recordedMembership(snapshot),
        packages: capturedSourcePackages(snapshot), replacements: capturedSourceReplacements(snapshot),
        cardRegexes: [], primaryWorldbooks: changes.map(({ sourceId, entry }) => ({ sourceId, enabled: entry.enabled })),
      },
      target: {
        coreVersion: BUNDLE_CORE_VERSION,
        installedBuiltinDlcs: installing ? installedIds : installedIds.filter(id => id !== owner.packageId),
        cardRegexes: [], primaryWorldbooks: changes.map(({ sourceId }) => ({ sourceId, enabled: false })),
        packages: selected.map(identity => ({
          release: planRelease(identity), installationOwnership: 'manual', entries: [],
          contentVersion: 4,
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

it.each(installedInjectionEdits)('refuses $name before writing an installed injection', async edit => {
  const fixture = await bundleHarness(true);
  const { adapter, harness, name, installedIds, injection } = fixture;
  const { replacements } = await injectionPatches(fixture);
  const side = { packages: [], cardRegexes: [], primaryWorldbooks: [] };
  async function proposal() {
    const snapshot = await capture(harness);
    return currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
      source: { ...side, ...recordedMembership(snapshot), replacements: capturedSourceReplacements(snapshot) },
      target: { ...side, coreVersion: BUNDLE_CORE_VERSION,
        installedBuiltinDlcs: [...installedIds, injection.packageId].sort(), replacements },
    });
  }
  await apply(harness, await proposal(), 'install_injection');
  const installed = adapter.state;
  adapter.state = {
    ...installed,
    regexes: installed.regexes.flatMap((regex, i) => i !== 0 || !('slot' in edit)
      ? [regex] : edit.slot ? [{ ...regex, ...edit.slot }] : []),
    worldbooks: installed.worldbooks.map(book => book.name !== name || !('uid' in edit) ? book : {
      ...book, entries: book.entries.map(entry => entry.uid === edit.uid ? { ...entry, ...edit.entry } : entry),
    }),
  };
  adapter.calls.length = 0;
  const pending = await proposal();
  await expect(prepare(harness, pending)).rejects.toThrow();
  expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', diagnostic: { reason: edit.failure } });
  if (edit.name === 'renamed directory') {
    expect(failureReports.at(-1)).toMatchObject({ error: { evidence: {
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.玄天界关键人物' }, failure: 'directory-binding',
    } } });
  }
  expect(adapter.calls).toEqual([]);
  if ('slot' in edit && edit.slot && 'replaceString' in edit.slot) {
    pending.target.replacements[0]!.write = 'restore';
    await apply(harness, pending, 'restore_slot');
    expect(adapter.state.regexes[0]).toEqual(installed.regexes[0]);
  }
});

it('restores one unpatched directory in place, keeping its switch, metadata and every other local edit', async () => {
  const fixture = await bundleHarness(true);
  const { adapter, harness, name, installedIds, injection, originals } = fixture;
  const { replacements } = await injectionPatches(fixture);
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.玄天界关键人物' };
  const side = { packages: [], cardRegexes: [], primaryWorldbooks: [] };
  const installedBuiltinDlcs = [...installedIds, injection.packageId].sort();
  const restore = {
    target, kind: 'worldbook', write: 'restore', declarations: [],
    contentSha256: await workshopReplacementContentSha256({ target, kind: 'worldbook', content: originals.get(target.entryId)! }),
  };
  async function proposal(restoring: boolean) {
    const snapshot = await capture(harness);
    return currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
      source: { ...side, ...recordedMembership(snapshot), replacements: capturedSourceReplacements(snapshot) },
      target: { ...side, coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs,
        replacements: [...replacements, ...restoring ? [restore] : []] },
    });
  }
  await apply(harness, await proposal(false), 'install_injection');
  // The host's own metadata, a switch the player turned off and a second edited entry stay as they are.
  const books = (content?: string) => adapter.state.worldbooks.map(book => book.name !== name ? book : {
    ...book, entries: book.entries.map(entry => entry.uid !== 36 ? entry
      : { ...entry, enabled: false, extra: { local: 'kept' }, ...(content !== undefined && { content }) }),
  });
  const expected = books();
  const edit = (content: string) => { adapter.state = { ...adapter.state, worldbooks: books(content) }; };
  edit('A removed character row');
  await expect(prepare(harness, await proposal(false))).rejects.toThrow();

  // A directory edited again after Preview is never overwritten.
  const stale = await proposal(true);
  edit('Edited after Preview');
  adapter.calls.length = 0;
  const { previewId } = await prepare(harness, stale);
  expect(await applyOutdated(harness, previewId, 'action_apply_stale_restore')).toMatchObject({ reason: 'source-state-changed' });
  expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale' });
  expect(adapter.calls).toEqual([]);

  await apply(harness, await proposal(true), 'restore_directory');
  expect(adapter.state.worldbooks).toEqual(expected);
  // The next capture reads the original back from the host and needs no restore.
  await prepare(harness, await proposal(false));
});

it('names every reason a card shows its original directories', async () => {
  const fixture = await bundleHarness(true);
  const { adapter, harness, name, installedIds, injection } = fixture;
  const { replacements } = await injectionPatches(fixture);
  const read = async () => (await runPromise(readWorkshopTavernRuntimeContent(adapter))).directories;
  expect(await read()).toBeUndefined();

  const snapshot = await capture(harness);
  const side = { packages: [], cardRegexes: [], primaryWorldbooks: [] };
  await apply(harness, currentPlan({
    kind: 'source-target', snapshotId: snapshot.snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence: [],
    source: { ...side, ...recordedMembership(snapshot), replacements: capturedSourceReplacements(snapshot) },
    target: { ...side, coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs: [...installedIds, injection.packageId].sort(), replacements },
  }), 'install_injection');
  const installed = adapter.state;
  const managedName = installed.bindings.additional[0]!;
  const primaryEntries = (change: (entries: typeof fixture.primary) => typeof fixture.primary) => ({
    ...installed, worldbooks: installed.worldbooks.map(book => book.name === name ? { ...book, entries: change([...book.entries]) } : book),
  });
  const characters = installed.worldbooks.find(book => book.name === name)!.entries.find(entry => entry.uid === 36)!;
  const withCharacters = (change: Partial<typeof characters>) =>
    primaryEntries(entries => entries.map(entry => entry.uid === 36 ? { ...entry, ...change } : entry));
  const row = characters.content.split('\n').find(line => line.includes('桃幽'))!;

  for (const [state, expected] of [
    [{ ...installed, cardName: 'Renamed card' }, { status: 'not-injected', reason: 'card-unrecognized' }],
    [{
      ...installed, bindings: { ...installed.bindings, additional: [] },
      worldbooks: installed.worldbooks.filter(book => book.name !== managedName),
    }, { status: 'not-injected', reason: 'managed-worldbook-missing' }],
    [primaryEntries(entries => entries.filter(entry => entry.uid !== 36)), { characters: { reason: 'entry-missing' } }],
    [withCharacters({ name: 'My characters' }), { characters: { reason: 'entry-retitled' } }],
    [withCharacters({ content: characters.content.replace(row, '') }), { characters: { reason: 'rows-invalid', missingRows: 1, repeatedRows: 0 } }],
    [withCharacters({ content: characters.content.replace(row, `${row}\n${row}`) }), { characters: { reason: 'rows-invalid', missingRows: 0, repeatedRows: 1 } }],
  ] satisfies readonly (readonly [typeof installed, object])[]) {
    adapter.state = state;
    expect(await read()).toMatchObject('status' in expected ? expected : {
      status: 'injected', resolutions: { factions: { status: 'filtered' }, characters: { status: 'unfiltered', ...expected.characters } },
    });
  }
});

it('checks retained local directories but accepts a provider removal that restores the readable original', async () => {
  const fixture = await bundleHarness();
  const { adapter, harness, name, installedIds, injection, originals } = fixture;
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
    const evidence = [provider];
    const version = (id: string) => id === injection.packageId ? injection.contentVersion : 4;
    return currentPlan({
      kind: 'source-target', snapshotId: snapshot.snapshotId,
      registry: { trustDomain: 'preview', generation: '1', indexSha256 }, evidence,
      source: {
        ...recordedMembership(snapshot),
        packages: capturedSourcePackages(snapshot).map(pkg => ({ ...pkg, contentVersion: version(pkg.release.packageId) })),
        replacements: capturedSourceReplacements(snapshot), cardRegexes: [], primaryWorldbooks: [],
      },
      target: {
        coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs: [...installedIds, injection.packageId].sort(), cardRegexes: [], primaryWorldbooks: [],
        packages: (keep ? evidence : []).map(identity => ({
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
  expect(directoryText(await runPromise(readWorkshopTavernRuntimeContent(adapter)), 'factions')).toBe(original.worldbook.content);
});
