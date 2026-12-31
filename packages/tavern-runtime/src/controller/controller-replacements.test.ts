import { CardOriginalsLoadError } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { generateWorkshopEntryEdits, type WorkshopEntryPatchOperation, type WorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernObservableHashPayloadV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { runPromise } from '@daoyuan/effect-kit/run';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopTavernHostWorldbookEntry } from '../domain';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import {
  applyOutdated,
  applyPreparedMessage,
  apply,
  artifactSha256,
  capture,
  capturedSourcePackages,
  capturedSourceReplacements,
  characterPlan,
  createHarness,
  currentPlan,
  entryId,
  failureReports,
  fixtureRelease,
  imageUrl,
  indexSha256,
  managedLedger,
  packageId,
  plan,
  planRelease,
  prepare,
  registerSignedEntry,
  registerSignedPatch,
  releaseDocumentSha256,
  resetControllerFixtures,
  signedWorldbook,
  signedScript,
  scriptHarness,
  storedScripts,
  upgradedArtifactSha256,
  upgradedReleaseDocumentSha256,
  verifiedTransportFor,
} from './__fixtures__/controller';
import { readWorkshopTavernRuntimeContent } from './inventory';
import type { WorkshopTavernPinnedCard } from './bundle-bindings';

beforeEach(resetControllerFixtures);

type Snapshot = Awaited<ReturnType<typeof capture>>;
type Harness = ReturnType<typeof createHarness>;
type PlanTargetPackage = WorkshopTavernApplyPlan['target']['packages'][number];
type PlanReplacement = WorkshopTavernApplyPlan['target']['replacements'][number];
type Declaration = PlanReplacement['declarations'][number];

const characterTarget = { packageId, entryId } as const;
const winterImage = { url: 'https://images.example/winter.webp', theme: 'Winter', tags: ['outdoor'] };
const summerImage = { url: 'https://images.example/summer.webp', theme: 'Summer', tags: [] };
const portrait = { url: imageUrl, theme: 'default', tags: [] };

/** An exact release of another package: `seed` keeps its hashes apart from the others'. */
function release(id: string, version: string, seed: string): WorkshopTavernReleaseIdentityV1 {
  return {
    packageId: id,
    version,
    releaseDocumentSha256: seed.repeat(64),
    artifact: { sha256: seed.repeat(63) + 'f', byteLength: 4, mediaType: 'application/vnd.daoyuan.dymod+zip' },
  };
}

const artA = release('mod:publisher.arta', '1.0.0', '1');
const artB = release('mod:publisher.artb', '1.0.0', '2');
const loreFix = release('mod:publisher.lorefix', '1.0.0', '3');
const loreOther = release('mod:publisher.loreother', '1.0.0', '4');
// The fixture owner's releases: `plan` and `characterPlan` install the first.
const ownerV1 = fixtureRelease('1.0.0', artifactSha256, releaseDocumentSha256);
const ownerV2 = fixtureRelease('2.0.0', upgradedArtifactSha256, upgradedReleaseDocumentSha256);

function patchEntryId(index: number): string {
  return `entry_01890d57-02d8-7cc1-98a1-1234567890${index.toString(16).padStart(2, '0')}`;
}

/** Signs one `replace` entry of a release and returns the declaration naming it. */
function signPatch(
  identity: WorkshopTavernReleaseIdentityV1,
  index: number,
  kind: PlanReplacement['kind'],
  target: PlanReplacement['target'],
  patch: readonly WorkshopEntryPatchOperation[] | WorkshopTextPatch,
): Declaration {
  const id = patchEntryId(index);
  registerSignedPatch(planRelease(identity), {
    entryId: id,
    kind,
    target: { ...target },
    ...('diff' in patch ? { textPatch: patch } : { patch: [...patch] }),
  });
  return { packageId: identity.packageId, version: identity.version, entryId: id };
}

/**
 * One target replacement of a plan, with the expected content the host must
 * derive.
 */
async function planReplacement(
  target: PlanReplacement['target'],
  kind: PlanReplacement['kind'],
  declarations: readonly Declaration[],
  expected: unknown,
  write: PlanReplacement['write'] = 'reconcile',
): Promise<PlanReplacement> {
  return {
    target: { ...target },
    kind,
    declarations: [...declarations],
    contentSha256: await workshopReplacementContentSha256({ target, kind, content: expected }),
    write,
  };
}

type TargetPackageSpec = Readonly<{
  release: WorkshopTavernReleaseIdentityV1;
  entries?: PlanTargetPackage['entries'];
}>;

/**
 * A plan from the captured installation to the selected packages.
 */
function replacementPlan(
  snapshot: Snapshot,
  packages: readonly TargetPackageSpec[],
  replacements: readonly PlanReplacement[],
  extra: Readonly<{
    cardRegexes?: Readonly<{ source: unknown[]; target: unknown[] }>;
    coreVersion?: string;
  }> = {},
): WorkshopTavernApplyPlan {
  return currentPlan({
    kind: 'source-target',
    snapshotId: snapshot.snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 },
    evidence: packages.map(({ release: identity }) => structuredClone(identity)),
    source: {
      packages: capturedSourcePackages(snapshot),
      cardRegexes: extra.cardRegexes?.source ?? [],
      primaryWorldbooks: [],
      replacements: capturedSourceReplacements(snapshot),
    },
    target: {
      ...(replacements.some(({ target }) => target.packageId === 'daoyuan.core') && { coreVersion: extra.coreVersion ?? coreVersion }),
      packages: packages.map(({ release: identity, entries = [] }) => ({
        release: planRelease(identity),
        installationOwnership: 'manual' as const,
        entries,
        ...(replacements.some(r => r.declarations.some(d => d.packageId === identity.packageId)) && { contentVersion: 4 }),
      })),
      cardRegexes: extra.cardRegexes?.target ?? [],
      primaryWorldbooks: [],
      replacements,
    },
  });
}

/** The fixture owner's installed entry as a target package entry: the live switch, the current body. */
function ownerEntry(
  snapshot: Snapshot,
  kind: 'character' | 'worldbook',
  body: 'preserve-current' | 'restore-signed' = 'preserve-current',
): PlanTargetPackage['entries'][number] {
  const installed = snapshot.worldbookEntries.find(({ managed }) => managed?.entryId === entryId);
  return { entryId, kind, enabled: installed?.entry.enabled ?? true, body: { mode: body } };
}

/** The owner's published Character, as `characterPlan` signs it. */
function signedCharacter(images: readonly Readonly<{ url: string; theme: string; tags: readonly string[] }>[] = [portrait]) {
  return { displayName: '林雪', images, worldbook: signedWorldbook() };
}

function managedEntries(adapter: FakeAdapter): readonly WorkshopTavernHostWorldbookEntry[] {
  return adapter.state.worldbooks
    .flatMap(({ entries }) => entries)
    .filter(({ name }) => name.startsWith('[MOD]'));
}

function managedEntry(adapter: FakeAdapter): WorkshopTavernHostWorldbookEntry {
  const [entry, ...others] = managedEntries(adapter);
  if (entry === undefined || others.length > 0) throw new TypeError('Expected one managed entry');
  return entry;
}

async function runtimeImages(adapter: FakeAdapter) {
  const content = await runPromise(readWorkshopTavernRuntimeContent(adapter));
  return content.entities.map(({ images }) => images.map(({ url }) => url));
}

/** The schema version of the snapshot Envelope the last capture sent. */
function lastSnapshotSchemaVersion(harness: Harness): unknown {
  const event = [...harness.emitted].reverse().find((message) => message.type === 'snapshot');
  if (event?.type !== 'snapshot') throw new TypeError('Expected a snapshot');
  return (JSON.parse(new TextDecoder().decode(event.snapshotBytes)) as { schemaVersion: unknown }).schemaVersion;
}

/** Prepares a plan the host must refuse; returns the failure it emitted. */
async function refusedPreparation(harness: Harness, selectedPlan: WorkshopTavernApplyPlan) {
  await expect(prepare(harness, selectedPlan)).rejects.toThrow('Expected prepared');
  return harness.emitted.at(-1);
}

describe('In-place replacement of package entries', () => {
  it('appends two Characters\' images once, keeps one at the first removal and the upgraded owner\'s list at the last', async () => {
    const harness = createHarness();
    const { adapter } = harness;
    await apply(harness, characterPlan((await capture(harness)).snapshotId), 'action_install_owner');
    const installedUid = managedEntry(adapter).uid;
    const installedName = managedEntry(adapter).name;
    const installedBody = managedEntry(adapter).content;

    const patchA = signPatch(artA, 1, 'character', characterTarget, [{ op: 'add', path: '/images/-', value: winterImage }]);
    const patchB = signPatch(artB, 2, 'character', characterTarget, [{ op: 'add', path: '/images/-', value: summerImage }]);
    const both = async (snapshot: Snapshot) => replacementPlan(snapshot, [
      { release: ownerV1, entries: [ownerEntry(snapshot, 'character')] },
      { release: artA },
      { release: artB },
    ], [await planReplacement(characterTarget, 'character', [patchA, patchB], signedCharacter([portrait, winterImage, summerImage]))]);

    await apply(harness, await both(await capture(harness)), 'action_install_art');
    const expectedImages = [portrait.url, winterImage.url, summerImage.url];
    expect(await runtimeImages(adapter)).toEqual([expectedImages]);
    const ledger = managedLedger(adapter);
    expect(ledger.replacements).toEqual([{
      target: characterTarget,
      kind: 'character',
      ownerVersion: ownerV1.version,
      declarations: [patchA, patchB].map(({ packageId: id, version, entryId: declared }) => ({ packageId: id, version, entryId: declared })),
      images: [portrait, winterImage, summerImage],
    }]);
    // Each art package is installed with no physical entry of its own.
    expect(ledger.packages.map(({ packageId: id, entries }) => [id, entries.length])).toEqual([
      [packageId, 1], [artA.packageId, 0], [artB.packageId, 0],
    ]);
    expect(ledger.packages[0]!.entries[0]).toMatchObject({ images: [portrait, winterImage, summerImage] });
    // Images are not Worldbook behavior: the Character's body and identity stay.
    expect(managedEntry(adapter)).toMatchObject({ uid: installedUid, name: installedName, content: installedBody });

    // Importing the same configuration again recomputes from the providers: no duplicate.
    await apply(harness, await both(await capture(harness)), 'action_reapply_art');
    expect(await runtimeImages(adapter)).toEqual([expectedImages]);
    expect(managedLedger(adapter).replacements[0]!.images).toEqual([portrait, winterImage, summerImage]);

    // Removing one provider keeps the other's image.
    const withoutA = await capture(harness);
    await apply(harness, replacementPlan(withoutA, [
      { release: ownerV1, entries: [ownerEntry(withoutA, 'character')] },
      { release: artB },
    ], [await planReplacement(characterTarget, 'character', [patchB], signedCharacter([portrait, summerImage]))]), 'action_remove_art_a');
    expect(await runtimeImages(adapter)).toEqual([[portrait.url, summerImage.url]]);
    expect(managedLedger(adapter).packages.map(({ packageId: id }) => id)).toEqual([packageId, artB.packageId]);

    // The owner upgrades while the patch remains: recomputed from the new original.
    const upgradedPortrait = { url: 'https://images.example/portrait-v2.webp', theme: 'default', tags: [] };
    registerSignedEntry(planRelease(ownerV2), entryId, {
      entryId, kind: 'character', defaultEnabled: true,
      content: { ...signedCharacter([upgradedPortrait]), images: [{ ...upgradedPortrait, tags: [] }] },
    });
    const upgrade = await capture(harness);
    await apply(harness, replacementPlan(upgrade, [
      { release: ownerV2, entries: [ownerEntry(upgrade, 'character', 'restore-signed')] },
      { release: artB },
    ], [await planReplacement(characterTarget, 'character', [patchB], signedCharacter([upgradedPortrait, summerImage]))]), 'action_upgrade_owner');
    expect(await runtimeImages(adapter)).toEqual([[upgradedPortrait.url, summerImage.url]]);

    // Removing the last provider leaves the upgraded owner's original list.
    const last = await capture(harness);
    await apply(harness, replacementPlan(last, [
      { release: ownerV2, entries: [ownerEntry(last, 'character')] },
    ], [await planReplacement(characterTarget, 'character', [], signedCharacter([upgradedPortrait]))]), 'action_remove_art_b');
    expect(await runtimeImages(adapter)).toEqual([[upgradedPortrait.url]]);
    expect(managedLedger(adapter).replacements).toEqual([]);
    expect(managedLedger(adapter).packages.map(({ packageId: id }) => id)).toEqual([packageId]);
    expect(managedEntry(adapter).uid).toBe(installedUid);
    expect(failureReports).toEqual([]);
  });

  function historicalLoreFix(harness: Harness) {
    const original = { displayName: '示例世界书', images: [], worldbook: signedWorldbook() };
    const prior = { ...original, worldbook: signedWorldbook('Old preface\nmanaged content') };
    const { textPatch } = generateWorkshopEntryEdits(prior, {
      ...original, worldbook: signedWorldbook('Old preface\npatched content'),
    }, '0.9.0');
    const fix = signPatch(loreFix, 3, 'worldbook', characterTarget, textPatch!);
    harness.verify.mockImplementation(async ({ plan, artifacts }) => ({
      ...verifiedTransportFor(plan, artifacts),
      historicalEntries: new Map([[workshopTavernReleaseCoordinateKeyV1(packageId, '0.9.0'), [
        { entryId, kind: 'worldbook', defaultEnabled: true, content: prior },
      ]]]),
    }));
    return { original, fix };
  }

  async function installCombinedText() {
    const harness = createHarness();
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install_owner');
    const installed = managedEntry(harness.adapter);
    const { original, fix } = historicalLoreFix(harness);
    const intro = signPatch(loreOther, 4, 'worldbook', characterTarget, {
      baseVersion: ownerV1.version, baseHash: 'sha256:0a10dad816a1435e3bd058fc127f7ad79cf8f73a589e9e9f534e7d17c2df4018',
      diff: '@@ -0,0 +1 @@\n+Intro\n',
    });
    const snapshot = await capture(harness);
    const content = 'Intro\npatched content';
    await apply(harness, replacementPlan(snapshot, [
      { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
      { release: loreFix },
      { release: loreOther },
    ], [await planReplacement(characterTarget, 'worldbook', [fix, intro], {
      ...original, worldbook: signedWorldbook(content),
    })]), 'action_combined_text');
    return { harness, installed, original, fix, content };
  }

  it('identifies reordered source providers before writing a replacement', async () => {
    const { harness, original } = await installCombinedText();
    const snapshot = await capture(harness);
    const removal = replacementPlan(snapshot, [
      { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
    ], [await planReplacement(characterTarget, 'worldbook', [], original)]);
    removal.source.replacements[0]!.declarations.reverse();
    const calls = harness.adapter.calls.length;
    expect(await refusedPreparation(harness, removal)).toMatchObject({
      type: 'failure', partial: false,
      diagnostic: { field: 'replacements', reason: 'replacement-content-mismatch', packageId, entryId },
    });
    expect(harness.adapter.calls).toHaveLength(calls);
  });

  it('recomputes the remaining historical edit after removing a current-version provider', async () => {
    const { harness, installed, original, fix, content } = await installCombinedText();
    expect(managedEntry(harness.adapter)).toEqual({ ...installed, content });
    const removal = await capture(harness);
    await apply(harness, replacementPlan(removal, [
      { release: ownerV1, entries: [ownerEntry(removal, 'worldbook')] },
      { release: loreFix },
    ], [await planReplacement(characterTarget, 'worldbook', [fix], {
      ...original, worldbook: signedWorldbook('patched content'),
    })]), 'action_remove_intro');
    expect(managedEntry(harness.adapter)).toEqual({ ...installed, content: 'patched content' });
    expect(managedLedger(harness.adapter).replacements).toMatchObject([{ declarations: [fix] }]);
  });

  it('patches a disabled Worldbook entry in place and restores it when the patch-only package goes', async () => {
    const harness = createHarness();
    const { adapter } = harness;
    await apply(harness, plan((await capture(harness)).snapshotId, { enabled: false }), 'action_install_disabled');
    const installed = managedEntry(adapter);
    expect(installed).toMatchObject({ enabled: false, content: 'managed content' });

    const fix = signPatch(loreFix, 3, 'worldbook', characterTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched content' },
    ]);
    const original = { displayName: '示例世界书', images: [], worldbook: signedWorldbook() };
    const patched = { ...original, worldbook: { ...original.worldbook, content: 'patched content' } };
    const snapshot = await capture(harness);
    await apply(harness, replacementPlan(snapshot, [
      { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
      { release: loreFix },
    ], [await planReplacement(characterTarget, 'worldbook', [fix], patched)]), 'action_install_fix');

    // Same UID, same name EJS looks it up by, still off: only the body changed.
    expect(managedEntry(adapter)).toEqual({ ...installed, content: 'patched content' });
    expect(managedLedger(adapter).packages.find(({ packageId: id }) => id === loreFix.packageId)?.entries).toEqual([]);

    const removal = await capture(harness);
    await apply(harness, replacementPlan(removal, [
      { release: ownerV1, entries: [ownerEntry(removal, 'worldbook')] },
    ], [await planReplacement(characterTarget, 'worldbook', [], original)]), 'action_remove_fix');
    expect(managedEntry(adapter)).toEqual(installed);
    expect(managedLedger(adapter).packages.map(({ packageId: id }) => id)).toEqual([packageId]);
    expect(managedLedger(adapter).replacements).toEqual([]);
  });

  it('installs more than 512 appended keywords beside a body edit', async () => {
    const harness = createHarness();
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install_owner');
    const original = { displayName: '示例世界书', images: [], worldbook: signedWorldbook() };
    const added = Array.from({ length: 600 }, (_, index) => `keyword ${index}`);
    const patched = { ...original, worldbook: {
      ...original.worldbook, content: 'patched content', keys: [...original.worldbook.keys, ...added],
    } };
    const { patch } = generateWorkshopEntryEdits(original, patched);
    expect(patch).toHaveLength(601);
    const fix = signPatch(loreFix, 3, 'worldbook', characterTarget, patch!);
    const snapshot = await capture(harness);
    await apply(harness, replacementPlan(snapshot, [
      { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
      { release: loreFix },
    ], [await planReplacement(characterTarget, 'worldbook', [fix], patched)]), 'action_install_keywords');

    expect(managedEntry(harness.adapter)).toMatchObject({
      content: 'patched content', strategy: { keys: patched.worldbook.keys },
    });
  });

  it('keeps a local edit on reconcile and restores the rebased text on restore', async () => {
    const harness = createHarness();
    const { adapter } = harness;
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install_owner');
    const { original, fix } = historicalLoreFix(harness);
    const patched = { ...original, worldbook: signedWorldbook('patched content') };
    const withFix = async (write: PlanReplacement['write']) => {
      const snapshot = await capture(harness);
      return replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
        { release: loreFix },
      ], [await planReplacement(characterTarget, 'worldbook', [fix], patched, write)]);
    };
    await apply(harness, await withFix('reconcile'), 'action_install_fix');
    const edit = (content: string) => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: book.entries.map((entry) => entry.uid === managedEntry(adapter).uid ? { ...entry, content } : entry),
        })),
      };
    };

    // Expected B, observed B: neither writes.
    await apply(harness, await withFix('restore'), 'action_restore_unchanged');
    expect(managedEntry(adapter).content).toBe('patched content');

    // Expected B, observed C: reconcile keeps C, restore writes B.
    edit('my local edit');
    await apply(harness, await withFix('reconcile'), 'action_reconcile_local_edit');
    expect(managedEntry(adapter).content).toBe('my local edit');
    await apply(harness, await withFix('restore'), 'action_restore_local_edit');
    expect(managedEntry(adapter).content).toBe('patched content');
    expect(managedEntry(adapter).enabled).toBe(true);
    expect(managedLedger(adapter).replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([ownerV1.version]);
  });

  it('recomputes from the upgraded owner\'s original over a local edit when the provider set stays', async () => {
    const harness = createHarness();
    const { adapter } = harness;
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install_owner');
    const installed = managedEntry(adapter);
    const keyFix = signPatch(loreFix, 3, 'worldbook', characterTarget, [
      { op: 'add', path: '/worldbook/keys/-', value: 'fix key' },
    ]);
    const original = { displayName: '示例世界书', images: [], worldbook: signedWorldbook() };
    const withKey = (owner: typeof original) => ({
      ...owner, worldbook: { ...owner.worldbook, keys: [...owner.worldbook.keys, 'fix key'] },
    });
    const installing = await capture(harness);
    await apply(harness, replacementPlan(installing, [
      { release: ownerV1, entries: [ownerEntry(installing, 'worldbook')] },
      { release: loreFix },
    ], [await planReplacement(characterTarget, 'worldbook', [keyFix], withKey(original))]), 'action_install_fix');
    adapter.state = {
      ...adapter.state,
      worldbooks: adapter.state.worldbooks.map((book) => ({
        ...book,
        entries: book.entries.map((entry) => entry.uid === installed.uid ? { ...entry, content: 'my local edit' } : entry),
      })),
    };

    // The owner upgrades (its entry is rewritten from the signed release) and
    // the same patch stays: the target takes the recomputed content.
    const originalV2 = { ...original, worldbook: signedWorldbook('managed content v2') };
    registerSignedEntry(planRelease(ownerV2), entryId, {
      entryId, kind: 'worldbook', defaultEnabled: true, content: originalV2,
    });
    const upgrade = await capture(harness);
    expect(upgrade.installation?.replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([ownerV1.version]);
    await apply(harness, replacementPlan(upgrade, [
      { release: ownerV2, entries: [ownerEntry(upgrade, 'worldbook', 'restore-signed')] },
      { release: loreFix },
    ], [await planReplacement(characterTarget, 'worldbook', [keyFix], withKey(originalV2))]), 'action_upgrade_owner');

    expect(managedEntry(adapter)).toMatchObject({
      uid: installed.uid, enabled: installed.enabled, content: 'managed content v2',
    });
    expect(managedEntry(adapter).strategy.keys).toContain('fix key');
    expect(managedLedger(adapter).replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([ownerV2.version]);
    expect(failureReports).toEqual([]);
  });

  describe('refuses a replacement before any host mutation', () => {
    async function installedOwner() {
      const harness = createHarness();
      await apply(harness, plan((await capture(harness)).snapshotId), 'action_install_owner');
      const snapshot = await capture(harness);
      const before = structuredClone(harness.adapter.state);
      const calls = harness.adapter.calls.length;
      const unchanged = () => {
        expect(harness.adapter.calls).toHaveLength(calls);
        expect(harness.adapter.state).toEqual(before);
      };
      return { harness, snapshot, unchanged };
    }
    const original = { displayName: '示例世界书', images: [], worldbook: signedWorldbook() };
    const withContent = (content: string) => ({ ...original, worldbook: { ...original.worldbook, content } });

    it('refuses an unavailable text baseline before writes, even when the hunk still fits', async () => {
      const { harness, snapshot, unchanged } = await installedOwner();
      const edit = signPatch(loreFix, 3, 'worldbook', characterTarget, {
        baseVersion: '0.9.0', baseHash: 'sha256:' + 'd'.repeat(64), diff: '@@ -0,0 +1 @@\n+Intro\n',
      });
      const other = signPatch(loreOther, 4, 'worldbook', characterTarget, [
        { op: 'test', path: '/worldbook/enabled', value: 'invalid' },
      ]);
      const emitted = await refusedPreparation(harness, replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
        { release: loreFix },
        { release: loreOther },
      ], [await planReplacement(characterTarget, 'worldbook', [edit, other], withContent('Intro\nmanaged content'))]));
      expect(emitted).toMatchObject({ partial: false, diagnostic: { reason: 'replacement-patch-invalid' } });
      expect(failureReports.at(-1)?.error).toMatchObject({ evidence: {
        pointer: '/worldbook/content', failure: 'text-base-mismatch', baseVersion: '0.9.0', contributors: [{ packageId: edit.packageId, entryId: edit.entryId }],
      } });
      unchanged();
    });

    it('names the pointer and both contributors of a conflict', async () => {
      const { harness, snapshot, unchanged } = await installedOwner();
      const first = signPatch(loreFix, 3, 'worldbook', characterTarget, [
        { op: 'replace', path: '/worldbook/content', value: 'first description' },
      ]);
      const second = signPatch(loreOther, 4, 'worldbook', characterTarget, [
        { op: 'replace', path: '/worldbook/content', value: 'second description' },
      ]);
      const emitted = await refusedPreparation(harness, replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
        { release: loreFix },
        { release: loreOther },
      ], [await planReplacement(characterTarget, 'worldbook', [first, second], withContent('first description'))]));

      expect(emitted).toMatchObject({
        type: 'failure',
        code: 'verification-failed',
        partial: false,
        diagnostic: {
          stage: 'target-materialization',
          field: 'replacements',
          reason: 'replacement-conflict',
          packageId,
          entryId,
        },
      });
      expect(failureReports).toContainEqual(expect.objectContaining({
        reason: 'replacement-conflict',
        error: expect.objectContaining({
          evidence: {
            kind: 'replacement',
            target: characterTarget,
            pointer: '/worldbook/content',
            contributors: [first, second],
            omittedContributorCount: 0,
          },
        }),
      }));
      unchanged();
    });

    it('rejects a patch whose test fails', async () => {
      const { harness, snapshot, unchanged } = await installedOwner();
      const stale = signPatch(loreFix, 3, 'worldbook', characterTarget, [
        { op: 'test', path: '/worldbook/content', value: 'an earlier description' },
        { op: 'replace', path: '/worldbook/content', value: 'patched content' },
      ]);
      const emitted = await refusedPreparation(harness, replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
        { release: loreFix },
      ], [await planReplacement(characterTarget, 'worldbook', [stale], withContent('patched content'))]));
      expect(emitted).toMatchObject({
        type: 'failure',
        diagnostic: { field: 'replacements', reason: 'replacement-patch-invalid', packageId, entryId },
      });
      unchanged();
    });

    it('rejects expected content that differs from the reviewed content', async () => {
      const { harness, snapshot, unchanged } = await installedOwner();
      const fix = signPatch(loreFix, 3, 'worldbook', characterTarget, [
        { op: 'replace', path: '/worldbook/content', value: 'patched content' },
      ]);
      const emitted = await refusedPreparation(harness, replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
        { release: loreFix },
      ], [await planReplacement(characterTarget, 'worldbook', [fix], withContent('what preview showed'))]));
      expect(emitted).toMatchObject({
        type: 'failure',
        diagnostic: { field: 'replacements', reason: 'replacement-content-mismatch', packageId, entryId },
      });
      unchanged();
    });

    it('rejects a plan that drops an installed provider without restoring its target', async () => {
      const { harness } = await installedOwner();
      const fix = signPatch(loreFix, 3, 'worldbook', characterTarget, [
        { op: 'replace', path: '/worldbook/content', value: 'patched content' },
      ]);
      const installing = await capture(harness);
      await apply(harness, replacementPlan(installing, [
        { release: ownerV1, entries: [ownerEntry(installing, 'worldbook')] },
        { release: loreFix },
      ], [await planReplacement(characterTarget, 'worldbook', [fix], withContent('patched content'))]), 'action_install_fix');
      const snapshot = await capture(harness);
      const calls = harness.adapter.calls.length;
      await refusedPreparation(harness, replacementPlan(snapshot, [
        { release: ownerV1, entries: [ownerEntry(snapshot, 'worldbook')] },
      ], []));
      expect(harness.adapter.calls).toHaveLength(calls);
      expect(managedEntry(harness.adapter).content).toBe('patched content');
    });
  });
});

const coreVersion = '5.6.0';
const dlc = release(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, coreVersion, '5');
const { members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/** The card's eight character-pool Regex as the card ships them. */
function slotRegex(index: number, enabled = true): WorkshopTavernObservedRegexV1 {
  return {
    id: `123e4567-e89b-42d3-a456-42661417401${index}`,
    scriptName: `Random pool ${index}`,
    enabled,
    findRegex: `/\\[${members[index]!.slot}\\]/u`,
    replaceString: `legacy-${index}`,
    trimStrings: [],
    source: { userInput: true, aiOutput: true, slashCommand: false, worldInfo: true, reasoning: false },
    destination: { display: true, prompt: true },
    runOnEdit: false,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
}

function tavernRegexOf(regex: WorkshopTavernObservedRegexV1) {
  const { substituteRegex: _substituteRegex, ...tavernRegex } = regex;
  return tavernRegex;
}

/** The pinned card: its eight slot Regex with their published Tavern originals. */
function pinnedCard(originals: readonly WorkshopTavernObservedRegexV1[]): WorkshopTavernPinnedCard {
  return {
    coreVersion,
    entries: originals.map((regex, index): CardBuiltinEntry => ({
      entryId: members[index]!.sourceEntryId,
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: regex.id,
        sourceName: regex.scriptName,
        contentHash: `sha256:${'0'.repeat(64)}`,
      },
      tavernRegex: { ...tavernRegexOf(regex), enabled: true },
    })),
  };
}

function slotOriginal(regex: WorkshopTavernObservedRegexV1) {
  return projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: { ...tavernRegexOf(regex), enabled: true } });
}

function slotTarget(index: number) {
  return { packageId: 'daoyuan.core', entryId: members[index]!.sourceEntryId };
}

async function builtinScriptReplacement(enabled: boolean) {
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.script.status' };
  const id = 'd556bd75-8bfe-48e8-b4cb-a7b177a95b0c';
  const original = signedScript(0, coreVersion);
  const native = { type: 'script', id, ...original, enabled };
  const { adapter, host } = scriptHarness({ tavernHelper: { scripts: [native] } });
  const card: WorkshopTavernPinnedCard = {
    coreVersion,
    entries: [{
      entryId: target.entryId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
      sourceBinding: { sourceType: 'script', sourceId: id, sourceName: original.name, contentHash: `sha256:${'a'.repeat(64)}` },
    }],
    originals: { status: 'loaded', originals: new Map([[target.entryId, original]]) },
  };
  const harness = createHarness(adapter, { coreCardSource: { resolve: () => Effect.succeed(card) } });
  const content = 'const patched = true;';
  const patch = signPatch(loreFix, 3, 'script', target, [{ op: 'replace', path: '/content', value: content }]);
  const install = replacementPlan(await capture(harness), [{ release: loreFix }], [
    await planReplacement(target, 'script', [patch], { ...original, content }),
  ]);
  return { target, original, native, adapter, host, harness, content, install };
}

it('accepts runtime state written by a starting built-in script after replacement', async () => {
  const { adapter, host, harness, install, native, content } = await builtinScriptReplacement(true);
  adapter.afterScriptMutation = () => host.server.replaceHelperField({ scripts: [{
    ...native, content, data: { started: true }, info: 'Ready', button: { enabled: true, buttons: [] },
  }] });

  const result = await apply(harness, install, 'install-script-startup');

  expect(result.partial).toBe(false);
  expect(storedScripts(host)).toMatchObject([{ content, data: { started: true } }]);
});

it.each([{ content: 'other code' }, { enabled: false }, { button: { enabled: false, buttons: [] } }])(
  'rejects built-in script readback drift in %j',
  async (drift) => {
    const { adapter, host, harness, install, native, content } = await builtinScriptReplacement(true);
    adapter.afterScriptMutation = () => host.server.replaceHelperField({ scripts: [{ ...native, content, ...drift }] });

    const prepared = await prepare(harness, install);
    await harness.send(applyPreparedMessage(prepared.previewId, 'install-script-drift'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure', code: 'partial-apply',
      diagnostic: { stage: 'apply-final-verification', field: 'replacements', reason: 'readback-mismatch' },
    });
  },
);

it('patches and restores a disabled built-in Helper script in place through the native writer', async () => {
  const { target, original, native, host, harness, content, install } = await builtinScriptReplacement(false);
  await apply(harness, install, 'install-script-replacement');
  expect(storedScripts(host)).toEqual([{ ...native, content }]);
  const removal = replacementPlan(await capture(harness), [], [await planReplacement(target, 'script', [], original)]);
  await apply(harness, removal, 'remove-script-replacement');
  expect(storedScripts(host)).toEqual([native]);
});

describe('Official character-pool DLC', () => {
  function cardHarness(regexes: readonly WorkshopTavernObservedRegexV1[], originals = regexes) {
    const adapter = new FakeAdapter();
    adapter.state = { ...adapter.state, cardName: '《道渊》v5.6', regexes: [...regexes] };
    const requested: string[] = [];
    const harness = createHarness(adapter, {
      coreCardSource: {
        resolve: input => Effect.sync(() => {
          requested.push(input.cardName ?? input.cardManifest!.coreVersion);
          return pinnedCard(originals);
        }),
      },
    });
    return { adapter, harness, requested };
  }

  const slotPatches = () => members.map((_, index) => signPatch(
    dlc,
    0x10 + index,
    'regex',
    slotTarget(index),
    workshopCharacterPoolSlotPatch(coreVersion, index),
  ));

  async function dlcPlan(
    snapshot: Snapshot,
    originals: readonly WorkshopTavernObservedRegexV1[],
    patches = slotPatches(),
  ) {
    return replacementPlan(snapshot, [{ release: dlc }], await Promise.all(patches.map((patch, index) => {
      const [findRegex, replaceString] = workshopCharacterPoolSlotPatch(coreVersion, index);
      return planReplacement(slotTarget(index), 'regex', [patch], {
        ...slotOriginal(originals[index]!),
        findRegex: findRegex.value,
        replaceString: replaceString.value,
      });
    })));
  }

  it('patches the eight slot Regex in place with zero additions, and removal restores the originals with the live switches', async () => {
    const originals = members.map((_, index) => slotRegex(index, index % 3 !== 0));
    const unrelated = {
      ...slotRegex(0), id: '123e4567-e89b-42d3-a456-426614174099', scriptName: 'Unrelated', replaceString: 'local',
    };
    const { adapter, harness, requested } = cardHarness([...originals, unrelated], originals);
    const initial = await capture(harness);
    expect(lastSnapshotSchemaVersion(harness)).toBe(6);

    await apply(harness, await dlcPlan(initial, originals), 'action_install_dlc');

    expect(requested).toEqual(['《道渊》v5.6']);
    expect(adapter.calls.filter((call) => call === 'regex')).toHaveLength(1);
    expect(adapter.state.regexes).toEqual([
      ...originals.map((regex, index) => {
        const [findRegex, replaceString] = workshopCharacterPoolSlotPatch(coreVersion, index);
        return { ...regex, findRegex: findRegex.value, replaceString: replaceString.value };
      }),
      unrelated,
    ]);
    const ledger = managedLedger(adapter);
    expect(ledger.packages).toEqual([expect.objectContaining({ packageId: dlc.packageId, version: coreVersion, entries: [] })]);
    expect(ledger.replacements.map(({ target }) => target)).toEqual(members.map((_, index) => slotTarget(index)));

    // The snapshot names the installed replacements, so it is sent as v7.
    const installed = await capture(harness);
    expect(lastSnapshotSchemaVersion(harness)).toBe(7);
    expect(installed.installation?.replacements).toHaveLength(8);

    // A switch the player turns off after installation stays off on removal.
    adapter.state = {
      ...adapter.state,
      regexes: adapter.state.regexes.map((regex) => regex.id === originals[1]!.id ? { ...regex, enabled: false } : regex),
    };
    const removal = await capture(harness);
    await apply(harness, replacementPlan(removal, [], await Promise.all(members.map((_, index) => (
      planReplacement(slotTarget(index), 'regex', [], slotOriginal(originals[index]!))
    )))), 'action_remove_dlc');

    expect(adapter.state.regexes).toEqual([
      ...originals.map((regex, index) => (index === 1 ? { ...regex, enabled: false } : regex)),
      unrelated,
    ]);
    expect(managedLedger(adapter).packages).toEqual([]);
    expect(managedLedger(adapter).replacements).toEqual([]);
    await capture(harness);
    expect(lastSnapshotSchemaVersion(harness)).toBe(6);
  });

  it('refuses the DLC before any write without the registered card source', async () => {
    const originals = members.map((_, index) => slotRegex(index));
    const adapter = new FakeAdapter();
    adapter.state = { ...adapter.state, regexes: [...originals] };
    const harness = createHarness(adapter);
    const emitted = await refusedPreparation(harness, await dlcPlan(await capture(harness), originals));
    expect(emitted).toMatchObject({
      type: 'failure',
      code: 'verification-failed',
      diagnostic: { field: 'replacements', reason: 'replacement-original-unavailable', packageId: 'daoyuan.core' },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('refuses a slot that does not end with the reviewed body', async () => {
    const originals = members.map((_, index) => slotRegex(index));
    const { adapter, harness } = cardHarness(originals);
    const snapshot = await capture(harness);
    const patches = slotPatches();
    // The release signs another body for the first slot.
    const tampered = signPatch(dlc, 0x10, 'regex', slotTarget(0), [{ op: 'replace', path: '/replaceString', value: 'other body' }]);
    const selected = replacementPlan(snapshot, [{ release: dlc }], await Promise.all(patches.map((patch, index) => {
      const [findRegex, replaceString] = workshopCharacterPoolSlotPatch(coreVersion, index);
      return planReplacement(slotTarget(index), 'regex', [patch], index === 0
        ? { ...slotOriginal(originals[0]!), replaceString: 'other body' }
        : { ...slotOriginal(originals[index]!), findRegex: findRegex.value, replaceString: replaceString.value });
    })));
    expect(tampered.entryId).toBe(patches[0]!.entryId);
    const emitted = await refusedPreparation(harness, selected);
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-patch-invalid', entryId: members[0]!.sourceEntryId },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('refuses a release for another core version', async () => {
    const originals = members.map((_, index) => slotRegex(index));
    const { adapter, harness } = cardHarness(originals);
    const snapshot = await capture(harness);
    const otherCore = release(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, '5.5.7', '6');
    const patches = members.map((_, index) => signPatch(
      otherCore, 0x10 + index, 'regex', slotTarget(index), workshopCharacterPoolSlotPatch('5.5.7', index),
    ));
    const emitted = await refusedPreparation(harness, replacementPlan(snapshot, [{ release: otherCore }], await Promise.all(
      patches.map((patch, index) => {
        const [findRegex, replaceString] = workshopCharacterPoolSlotPatch('5.5.7', index);
        return planReplacement(slotTarget(index), 'regex', [patch], {
          ...slotOriginal(originals[index]!), findRegex: findRegex.value, replaceString: replaceString.value,
        });
      }),
    )));
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-target-unavailable' },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('refuses the apply as stale when a slot Regex drifts after preparation', async () => {
    const originals = members.map((_, index) => slotRegex(index));
    const { adapter, harness } = cardHarness(originals);
    const prepared = await prepare(harness, await dlcPlan(await capture(harness), originals));
    adapter.state = {
      ...adapter.state,
      regexes: adapter.state.regexes.map((regex, index) => (index === 0 ? { ...regex, findRegex: '/custom/u' } : regex)),
    };

    expect(await applyOutdated(harness, prepared.previewId, 'action_apply_drifted_dlc')).toMatchObject({ reason: 'source-state-changed', field: 'replacements' });

    expect(harness.emitted.at(-1)).toMatchObject({ type: 'failure', code: 'stale', partial: false });
    expect(adapter.calls).toEqual([]);
  });
});

describe('In-place replacement of built-in Worldbook entries', () => {
  const resourceTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.xuantian_resource' } as const;
  /** A default-off EJS resource of the card, read through `getwi` by its name. */
  const resource: WorkshopTavernHostWorldbookEntry = {
    uid: 7,
    name: 'Xuantian resource',
    enabled: false,
    strategy: { type: 'constant', keys: [], keysSecondary: { logic: 'and_any', keys: [] }, scanDepth: 'same_as_global' },
    position: { type: 'at_depth', role: 'system', depth: 4, order: 100 },
    content: 'original resource',
    probability: 100,
    recursion: { preventIncoming: false, preventOutgoing: false, delayUntil: null },
    effect: { sticky: null, cooldown: null, delay: null },
    group: '',
    groupOverride: false,
    groupWeight: 100,
    useGroupScoring: false,
    outletName: '',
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
    extra: { hostOnly: 'kept' },
  };

  async function observableHash(entry: WorkshopTavernHostWorldbookEntry): Promise<string> {
    const { extra: _extra, ...observed } = entry;
    const payload = workshopTavernObservableHashPayloadV1(
      projectWorkshopTavernObservableV2ToV1(projectWorkshopTavernWorldbookObservableV2(observed)),
    );
    return `sha256:${await digestSha256Hex(new TextEncoder().encode(canonicalizeJson(payload)))}`;
  }

  async function primaryHarness() {
    const adapter = new FakeAdapter();
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'Card Book', additional: [] },
      worldbooks: [{ name: 'Card Book', entries: [resource] }],
    };
    const card: WorkshopTavernPinnedCard = {
      coreVersion,
      entries: [{
        entryId: resourceTarget.entryId,
        kind: 'worldbook',
        provenance: 'source-backed',
        defaultEnabled: false,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: resource.uid,
          sourceName: resource.name,
          contentHash: `sha256:${'0'.repeat(64)}`,
          tavernObservableHash: await observableHash(resource),
        },
      }],
    };
    // The card the host pins for each apply; a test may change it between applies.
    let pinned = card;
    const harness = createHarness(adapter, { coreCardSource: {
      resolve: input => Effect.sync(() => input.cardName !== undefined ? pinned : { ...card, originals: { status: 'loaded', originals: new Map([[resourceTarget.entryId, original]]) } }),
    } });
    const { extra: _extra, ...observed } = resource;
    const observable = projectWorkshopTavernWorldbookObservableV2(observed);
    if (observable.kind !== 'worldbook') throw new TypeError('Expected a Worldbook observable');
    const original = projectTavernOriginalToWorkshopEntryContent({
      kind: 'worldbook',
      observable,
      identity: { id: resource.uid, comment: resource.name, enabled: false, displayName: resource.name },
    });
    const pin = (next: WorkshopTavernPinnedCard) => {
      pinned = next;
    };
    return { adapter, harness, original, card, pin };
  }

  const primaryEntry = (adapter: FakeAdapter) => adapter.state.worldbooks
    .find(({ name }) => name === 'Card Book')!.entries.find(({ uid }) => uid === resource.uid)!;

  it('retains built-in draw flags through capture and drops them on restoration', async () => {
    const { adapter, harness, original, card, pin } = await primaryHarness();
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.character.xuantian' };
    const entry = card.entries[0]!;
    if (entry.kind !== 'worldbook') throw new TypeError('Expected the primary book fixture');
    pin({ ...card, entries: [{ ...entry, entryId: target.entryId, kind: 'character' }] });
    const injection = { beautyRankings: false };
    const patch = signPatch(loreFix, 3, 'character', target, [{ op: 'add', path: '/injection', value: injection }]);
    await apply(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(target, 'character', [patch], { ...original, injection }),
    ]), 'action_character_pool_flags');
    const snapshot = await capture(harness);
    expect(snapshot.installation?.replacements[0]?.builtinCharacter).toEqual({ uid: resource.uid, injection });
    await apply(harness, replacementPlan(snapshot, [], [
      await planReplacement(target, 'character', [], original),
    ]), 'action_remove_flags');
    expect(managedLedger(adapter).replacements).toEqual([]);
  });

  it('merges an older core edit on upgrade, then restores the new core without the provider', async () => {
    const { adapter, harness, original, card, pin } = await primaryHarness();
    const { published } = await loadPublishedCardCoreSnapshot('5.6.0');
    const next = '5.7.0';
    const body = (content: string) => ({ ...original, worldbook: { ...original.worldbook, content } });
    const { textPatch } = generateWorkshopEntryEdits(original, body('revised'), coreVersion);
    const edit = signPatch(loreFix, 3, 'worldbook', resourceTarget, textPatch!);
    const providers = [{ release: loreFix }] as const;
    await apply(harness, replacementPlan(await capture(harness), providers, [
      await planReplacement(resourceTarget, 'worldbook', [edit], body('revised')),
    ]), 'action_install_lore');
    const current = body('New preface\noriginal resource');
    pin({ ...card, coreVersion: next, originals: { status: 'loaded', originals: new Map([[resourceTarget.entryId, current]]) } });
    harness.verify.mockImplementation(async ({ plan, artifacts }) => ({
      ...verifiedTransportFor(plan, artifacts),
      historicalCard: version => version === coreVersion ? published.data : undefined,
    }));
    await apply(harness, replacementPlan(await capture(harness), providers, [
      await planReplacement(resourceTarget, 'worldbook', [edit], body('New preface\nrevised')),
    ], { coreVersion: next }), 'action_upgrade_lore');
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: 'New preface\nrevised' });
    expect(managedLedger(adapter).replacements[0]?.ownerVersion).toBe(next);
    await apply(harness, replacementPlan(await capture(harness), [], [
      await planReplacement(resourceTarget, 'worldbook', [], current),
    ], { coreVersion: next }), 'action_remove_lore');
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: current.worldbook.content });
  });

  it('rewrites a disabled resource in place, and recomputes it only from a published original', async () => {
    const { adapter, harness, original, card, pin } = await primaryHarness();
    const fix = signPatch(loreFix, 3, 'worldbook', resourceTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    const patched = { ...original, worldbook: { ...original.worldbook, content: 'patched resource' } };
    await apply(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(resourceTarget, 'worldbook', [fix], patched),
    ]), 'action_patch_resource');

    // Same UID and name its EJS caller reads, still off, host metadata kept.
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: 'patched resource' });
    expect(managedLedger(adapter).replacements).toEqual([{
      target: resourceTarget,
      kind: 'worldbook',
      ownerVersion: coreVersion,
      declarations: [{ packageId: loreFix.packageId, version: loreFix.version, entryId: fix.entryId }],
      images: [],
    }]);

    // The card states no Worldbook original, and the patched record is none:
    // removing the patch is refused rather than guessed, before any write.
    const calls = adapter.calls.length;
    const emitted = await refusedPreparation(harness, replacementPlan(await capture(harness), [], [
      await planReplacement(resourceTarget, 'worldbook', [], original),
    ]));
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-original-unavailable', entryId: resourceTarget.entryId },
    });

    // An outage says nothing about the entry: the read is the reason, and its cause is kept.
    const outage = new CardOriginalsLoadError('network', 'offline');
    pin({ ...card, originals: { status: 'unavailable', error: outage } });
    expect(await refusedPreparation(harness, replacementPlan(await capture(harness), [], [
      await planReplacement(resourceTarget, 'worldbook', [], original),
    ]))).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-original-unreachable', entryId: resourceTarget.entryId },
    });
    expect(failureReports.at(-1)?.error).toMatchObject({ cause: outage });
    expect(adapter.calls).toHaveLength(calls);
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: 'patched resource' });
  });

  it('reconciles a patched resource from its document original and restores it when the last patch goes', async () => {
    const { adapter, harness, original, card, pin } = await primaryHarness();
    // The card originals document proved the resource's published original.
    pin({ ...card, originals: { status: 'loaded', originals: new Map([[resourceTarget.entryId, original]]) } });
    const fix = signPatch(loreFix, 3, 'worldbook', resourceTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    await apply(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(resourceTarget, 'worldbook', [fix], {
        ...original, worldbook: { ...original.worldbook, content: 'patched resource' },
      }),
    ]), 'action_patch_resource');
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: 'patched resource' });

    // A provider upgrade recomputes from the original, though the record is patched.
    const fixV2Release = release(loreFix.packageId, '2.0.0', '6');
    const fixV2 = signPatch(fixV2Release, 6, 'worldbook', resourceTarget, [
      { op: 'add', path: '/worldbook/keys/-', value: 'resource key' },
    ]);
    await apply(harness, replacementPlan(await capture(harness), [{ release: fixV2Release }], [
      await planReplacement(resourceTarget, 'worldbook', [fixV2], {
        ...original, worldbook: { ...original.worldbook, keys: [...original.worldbook.keys, 'resource key'] },
      }),
    ]), 'action_upgrade_fix');
    const upgraded = primaryEntry(adapter);
    expect(upgraded).toMatchObject({ uid: resource.uid, name: resource.name, enabled: false, content: 'original resource' });
    expect(upgraded.strategy.keys).toEqual(['resource key']);
    expect(upgraded.extra).toEqual(resource.extra);

    // With the same card and providers, reconcile keeps a local edit.
    const editResource = (change: Partial<WorkshopTavernHostWorldbookEntry>) => {
      adapter.state = {
        ...adapter.state,
        worldbooks: adapter.state.worldbooks.map((book) => ({
          ...book,
          entries: book.entries.map((entry) => (entry.uid === resource.uid ? { ...entry, ...change } : entry)),
        })),
      };
    };
    const fixedV1 = { ...original, worldbook: { ...original.worldbook, keys: [...original.worldbook.keys, 'resource key'] } };
    editResource({ content: 'my local edit' });
    await apply(harness, replacementPlan(await capture(harness), [{ release: fixV2Release }], [
      await planReplacement(resourceTarget, 'worldbook', [fixV2], fixedV1),
    ]), 'action_reconcile_local_edit');
    expect(primaryEntry(adapter)).toMatchObject({ content: 'my local edit' });
    expect(managedLedger(adapter).replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([coreVersion]);

    // The card is replaced by its next core version while the same patch
    // remains: the record is the new card's unpatched original, and the
    // reconcile recomputes every contribution from it, writing once.
    const nextCore = '5.6.1';
    const originalV2 = { ...original, worldbook: { ...original.worldbook, content: 'resource of the next version' } };
    pin({ ...card, coreVersion: nextCore, originals: { status: 'loaded', originals: new Map([[resourceTarget.entryId, originalV2]]) } });
    editResource({ content: 'resource of the next version', strategy: resource.strategy });
    const replaced = await capture(harness);
    expect(replaced.installation?.replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([coreVersion]);
    await apply(harness, replacementPlan(replaced, [{ release: fixV2Release }], [
      await planReplacement(resourceTarget, 'worldbook', [fixV2], {
        ...originalV2, worldbook: { ...originalV2.worldbook, keys: [...originalV2.worldbook.keys, 'resource key'] },
      }),
    ], { coreVersion: nextCore }), 'action_upgrade_card');
    expect(primaryEntry(adapter)).toMatchObject({ content: 'resource of the next version', enabled: false });
    expect(primaryEntry(adapter).strategy.keys).toEqual(['resource key']);
    expect(managedLedger(adapter).replacements.map(({ ownerVersion }) => ownerVersion)).toEqual([nextCore]);

    // The last patch goes: the record returns to the final version's original,
    // keeping its UID, name, live switch and host metadata.
    await apply(harness, replacementPlan(await capture(harness), [], [
      await planReplacement(resourceTarget, 'worldbook', [], originalV2),
    ], { coreVersion: nextCore }), 'action_remove_fix');
    expect(primaryEntry(adapter)).toEqual({ ...resource, content: 'resource of the next version' });
    expect(managedLedger(adapter).replacements).toEqual([]);
  });

  it('refuses a plan reviewed against another core version of the card', async () => {
    const { adapter, harness, original } = await primaryHarness();
    const fix = signPatch(loreFix, 3, 'worldbook', resourceTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    const emitted = await refusedPreparation(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(resourceTarget, 'worldbook', [fix], {
        ...original, worldbook: { ...original.worldbook, content: 'patched resource' },
      }),
    ], { coreVersion: '5.5.7' }));
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-content-mismatch', entryId: resourceTarget.entryId },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('refuses the rewrite before any write when the bridge cannot rewrite entries in place', async () => {
    const { adapter, harness, original } = await primaryHarness();
    adapter.rewritesWorldbookEntries = false;
    const fix = signPatch(loreFix, 3, 'worldbook', resourceTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    const emitted = await refusedPreparation(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(resourceTarget, 'worldbook', [fix], {
        ...original, worldbook: { ...original.worldbook, content: 'patched resource' },
      }),
    ]));
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'host-capability-unavailable', entryId: resourceTarget.entryId },
    });
    expect(adapter.calls).toEqual([]);
  });

  it('treats an edited built-in entry as having no available original', async () => {
    const { adapter, harness, original } = await primaryHarness();
    adapter.state = {
      ...adapter.state,
      worldbooks: [{ name: 'Card Book', entries: [{ ...resource, content: 'locally edited' }] }],
    };
    const fix = signPatch(loreFix, 3, 'worldbook', resourceTarget, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    const emitted = await refusedPreparation(harness, replacementPlan(await capture(harness), [{ release: loreFix }], [
      await planReplacement(resourceTarget, 'worldbook', [fix], {
        ...original, worldbook: { ...original.worldbook, content: 'patched resource' },
      }),
    ]));
    expect(emitted).toMatchObject({
      type: 'failure',
      diagnostic: { field: 'replacements', reason: 'replacement-original-unavailable', entryId: resourceTarget.entryId },
    });
    expect(adapter.calls).toEqual([]);
  });
});
