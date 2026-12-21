import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';
import {
  decodeWorkshopTavernSnapshotBytes,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernApplyPlanSchemaV3,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernReleaseIdentityV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';
import * as Effect from 'effect/Effect';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopTavernHostWorldbookEntry } from '../domain';
import { FakeAdapter } from './__fixtures__/fake-adapter';
import {
  apply,
  applyPreparedMessage,
  capture,
  capturedSourcePackages,
  capturedSourceReplacements,
  createHarness,
  currentPlan,
  failureReports,
  indexSha256,
  installationId,
  packageId,
  plan,
  planRelease,
  prepare,
  registerSignedPatch,
  removalPlan,
  resetControllerFixtures,
  scriptHarness,
  scriptPlan,
  signedScript,
  storedScripts,
} from './__fixtures__/controller';
import type { WorkshopTavernPinnedCard } from './bundle-bindings';

beforeEach(resetControllerFixtures);

type Snapshot = Awaited<ReturnType<typeof capture>>;
type PlanReplacement = WorkshopTavernApplyPlan['target']['replacements'][number];
type Declaration = PlanReplacement['declarations'][number];

const managedName = `DaoYuan Workshop · ${installationId}`;
const coreVersion = '5.6.0';

function release(id: string, version: string, seed: string): WorkshopTavernReleaseIdentityV1 {
  return {
    packageId: id,
    version,
    releaseDocumentSha256: seed.repeat(64),
    artifact: { sha256: seed.repeat(63) + 'f', byteLength: 4, mediaType: 'application/vnd.daoyuan.dymod+zip' },
  };
}

const loreFix = release('mod:publisher.lorefix', '1.0.0', '3');
const dlc = release(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId, coreVersion, '5');
const { members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/** Signs one `replace` entry of a release and returns the declaration naming it. */
function signPatch(
  identity: WorkshopTavernReleaseIdentityV1,
  index: number,
  kind: PlanReplacement['kind'],
  target: PlanReplacement['target'],
  patch: readonly WorkshopEntryPatchOperation[],
): Declaration {
  const id = `entry_01890d57-02d8-7cc1-98a1-1234567890${index.toString(16).padStart(2, '0')}`;
  registerSignedPatch(planRelease(identity), { entryId: id, kind, target: { ...target }, patch: [...patch] });
  return { packageId: identity.packageId, version: identity.version, entryId: id };
}

async function planReplacement(
  target: PlanReplacement['target'],
  kind: PlanReplacement['kind'],
  declarations: readonly Declaration[],
  expected: unknown,
): Promise<PlanReplacement> {
  return {
    target: { ...target },
    kind,
    declarations: [...declarations],
    contentSha256: await workshopReplacementContentSha256({ target, kind, content: expected }),
    write: 'reconcile',
  };
}

/** A plan from the captured installation to patch-only packages and core replacements. */
function replacementPlan(
  snapshot: Snapshot,
  providers: readonly WorkshopTavernReleaseIdentityV1[],
  replacements: readonly PlanReplacement[],
): WorkshopTavernApplyPlan {
  return currentPlan({
    kind: 'source-target',
    snapshotId: snapshot.snapshotId,
    registry: { trustDomain: 'preview', generation: '1', indexSha256 },
    evidence: providers.map((identity) => structuredClone(identity)),
    source: {
      packages: capturedSourcePackages(snapshot),
      cardRegexes: [],
      primaryWorldbooks: [],
      replacements: capturedSourceReplacements(snapshot),
    },
    target: {
      coreVersion,
      packages: providers.map((identity) => ({
        release: planRelease(identity),
        installationOwnership: 'manual' as const,
        entries: [],
        contentVersion: 4,
      })),
      cardRegexes: [],
      primaryWorldbooks: [],
      replacements,
    },
  });
}

/** The same plan, deleting the installation once its empty target is verified. */
function retiring(selected: WorkshopTavernApplyPlan): WorkshopTavernApplyPlan {
  return workshopTavernApplyPlanSchemaV3.parse({ ...selected, retire: true });
}

/** Lets the fixture host delete Workshop books, as a current owner bridge does. */
function deletesWorldbooks<Adapter extends FakeAdapter>(adapter: Adapter): Adapter {
  adapter.installationMaintenance = { ...adapter.installationMaintenance, deleteWorldbook: true };
  return adapter;
}

/** The managed book is unlinked, then deleted, and the result names no installation. */
function expectRetired(adapter: FakeAdapter, result: Awaited<ReturnType<typeof apply>>) {
  expect(result.partial).toBe(false);
  expect(adapter.calls.slice(-2)).toEqual(['rebind', `worldbook-delete:${managedName}`]);
  expect(adapter.state.worldbooks.map(({ name }) => name)).not.toContain(managedName);
  expect(adapter.state.bindings.additional).not.toContain(managedName);
  expect(decodeWorkshopTavernSnapshotBytes(result.snapshotBytes).installation).toBeNull();
  expect(failureReports).toEqual([]);
}

describe('Retiring an installation', () => {
  it('removes the package\'s managed Regex and Script, then unlinks and deletes the managed worldbook', async () => {
    const { adapter, host, harness } = scriptHarness();
    deletesWorldbooks(adapter);
    await apply(harness, scriptPlan((await capture(harness)).snapshotId, [{ index: 0 }], { regex: true }), 'action_install');
    expect(storedScripts(host)).toHaveLength(1);
    expect(adapter.state.regexes).toHaveLength(1);
    expect(adapter.state.bindings.additional).toEqual([managedName]);

    const installed = await capture(harness);
    const result = await apply(harness, retiring(removalPlan(installed.snapshotId, [packageId])), 'action_retire');

    expect(storedScripts(host)).toEqual([]);
    expect(adapter.state.regexes).toEqual([]);
    expect(adapter.state.worldbooks).toEqual([]);
    expect(adapter.state.bindings).toEqual({ primary: null, additional: [] });
    expectRetired(adapter, result);
  });

  it('restores a replaced built-in Worldbook entry before deleting the managed worldbook', async () => {
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.xuantian_resource' } as const;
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
    const adapter = deletesWorldbooks(new FakeAdapter());
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'Card Book', additional: [] },
      worldbooks: [{ name: 'Card Book', entries: [resource] }],
    };
    const { extra: _extra, ...observed } = resource;
    const observable = projectWorkshopTavernWorldbookObservableV2(observed);
    if (observable.kind !== 'worldbook') throw new TypeError('Expected a Worldbook observable');
    const original = projectTavernOriginalToWorkshopEntryContent({
      kind: 'worldbook',
      observable,
      identity: { id: resource.uid, comment: resource.name, enabled: false, displayName: resource.name },
    });
    const card: WorkshopTavernPinnedCard = {
      coreVersion,
      entries: [{
        entryId: target.entryId,
        kind: 'worldbook',
        provenance: 'source-backed',
        defaultEnabled: false,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: resource.uid,
          sourceName: resource.name,
          contentHash: `sha256:${'0'.repeat(64)}`,
        },
      }],
      originals: new Map([[target.entryId, original]]),
    };
    const harness = createHarness(adapter, { coreCardSource: { resolve: () => Effect.succeed(card) } });
    const fix = signPatch(loreFix, 3, 'worldbook', target, [
      { op: 'replace', path: '/worldbook/content', value: 'patched resource' },
    ]);
    await apply(harness, replacementPlan(await capture(harness), [loreFix], [
      await planReplacement(target, 'worldbook', [fix], {
        ...original, worldbook: { ...original.worldbook, content: 'patched resource' },
      }),
    ]), 'action_patch_resource');
    const primaryEntry = () => adapter.state.worldbooks.find(({ name }) => name === 'Card Book')!.entries[0];
    expect(primaryEntry()).toEqual({ ...resource, content: 'patched resource' });

    const result = await apply(harness, retiring(replacementPlan(await capture(harness), [], [
      await planReplacement(target, 'worldbook', [], original),
    ])), 'action_retire');

    expect(primaryEntry()).toEqual(resource);
    expect(adapter.state.worldbooks.map(({ name }) => name)).toEqual(['Card Book']);
    expect(adapter.state.bindings).toEqual({ primary: 'Card Book', additional: [] });
    expectRetired(adapter, result);
  });

  it('restores replaced built-in Regex with their live switches before deleting the managed worldbook', async () => {
    const slotRegex = (index: number, enabled: boolean): WorkshopTavernObservedRegexV1 => ({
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
    });
    const tavernRegexOf = ({ substituteRegex: _substituteRegex, ...tavernRegex }: WorkshopTavernObservedRegexV1) => tavernRegex;
    const slotOriginal = (regex: WorkshopTavernObservedRegexV1) => projectTavernOriginalToWorkshopEntryContent({
      kind: 'regex', tavernRegex: { ...tavernRegexOf(regex), enabled: true },
    });
    const slotTarget = (index: number) => ({ packageId: 'daoyuan.core', entryId: members[index]!.sourceEntryId });
    const originals = members.map((_, index) => slotRegex(index, index % 3 !== 0));
    const card: WorkshopTavernPinnedCard = {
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
    const adapter = deletesWorldbooks(new FakeAdapter());
    adapter.state = { ...adapter.state, cardName: '《道渊》v5.6', regexes: [...originals] };
    const harness = createHarness(adapter, { coreCardSource: { resolve: () => Effect.succeed(card) } });
    await apply(harness, replacementPlan(await capture(harness), [dlc], await Promise.all(members.map((_, index) => {
      const [findRegex, replaceString] = workshopCharacterPoolSlotPatch(coreVersion, index);
      const patch = signPatch(dlc, 0x10 + index, 'regex', slotTarget(index), workshopCharacterPoolSlotPatch(coreVersion, index));
      return planReplacement(slotTarget(index), 'regex', [patch], {
        ...slotOriginal(originals[index]!), findRegex: findRegex.value, replaceString: replaceString.value,
      });
    }))), 'action_install_dlc');
    // A switch the player turns off after installation stays off on removal.
    adapter.state = {
      ...adapter.state,
      regexes: adapter.state.regexes.map((regex) => regex.id === originals[1]!.id ? { ...regex, enabled: false } : regex),
    };

    const result = await apply(harness, retiring(replacementPlan(await capture(harness), [], await Promise.all(members.map(
      (_, index) => planReplacement(slotTarget(index), 'regex', [], slotOriginal(originals[index]!)),
    )))), 'action_retire');

    expect(adapter.state.regexes).toEqual(originals.map((regex, index) => (index === 1 ? { ...regex, enabled: false } : regex)));
    expectRetired(adapter, result);
  });

  it('restores a replaced built-in Helper script before deleting the managed worldbook', async () => {
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.script.status' };
    const id = 'd556bd75-8bfe-48e8-b4cb-a7b177a95b0c';
    const original = signedScript(0, coreVersion);
    const native = { type: 'script', id, ...original, enabled: false };
    const { adapter, host } = scriptHarness({ tavernHelper: { scripts: [native] } });
    deletesWorldbooks(adapter);
    const card: WorkshopTavernPinnedCard = {
      coreVersion,
      entries: [{
        entryId: target.entryId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
        sourceBinding: { sourceType: 'script', sourceId: id, sourceName: original.name, contentHash: `sha256:${'a'.repeat(64)}` },
      }],
      originals: new Map([[target.entryId, original]]),
    };
    const harness = createHarness(adapter, { coreCardSource: { resolve: () => Effect.succeed(card) } });
    const content = 'const patched = true;';
    const patch = signPatch(loreFix, 3, 'script', target, [{ op: 'replace', path: '/content', value: content }]);
    await apply(harness, replacementPlan(await capture(harness), [loreFix], [
      await planReplacement(target, 'script', [patch], { ...original, content }),
    ]), 'action_patch_script');
    expect(storedScripts(host)).toEqual([{ ...native, content }]);

    const result = await apply(harness, retiring(replacementPlan(await capture(harness), [], [
      await planReplacement(target, 'script', [], original),
    ])), 'action_retire');

    expect(storedScripts(host)).toEqual([native]);
    expectRetired(adapter, result);
  });

  it('refuses a retiring plan before any write when the host cannot delete worldbooks', async () => {
    const harness = createHarness();
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install');
    const calls = harness.adapter.calls.length;
    const installed = harness.adapter.state;

    await expect(prepare(harness, retiring(removalPlan((await capture(harness)).snapshotId, [packageId]))))
      .rejects.toThrow('Expected prepared');

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      partial: false,
      diagnostic: { field: 'worldbook', reason: 'host-capability-unavailable' },
    });
    expect(harness.adapter.calls).toHaveLength(calls);
    expect(harness.adapter.state).toBe(installed);
  });

  it('fails as a partial apply when the host keeps the deleted worldbook', async () => {
    const harness = createHarness(deletesWorldbooks(new FakeAdapter()));
    harness.adapter.keepsDeletedWorldbooks = true;
    await apply(harness, plan((await capture(harness)).snapshotId), 'action_install');

    const prepared = await prepare(harness, retiring(removalPlan((await capture(harness)).snapshotId, [packageId])));
    await harness.send(applyPreparedMessage(prepared.previewId, 'action_retire'));

    expect(harness.emitted.at(-1)).toMatchObject({
      type: 'failure',
      code: 'partial-apply',
      partial: true,
      diagnostic: { stage: 'apply-final-verification', field: 'worldbook', reason: 'readback-mismatch' },
    });
    expect(failureReports).toMatchObject([{
      error: { name: 'WorkshopTavernApplyReadbackMismatchError', slot: 'managed-worldbook' },
      diagnostics: { verification: { status: 'mismatch', slot: 'managed-worldbook' } },
    }]);
    expect(harness.adapter.calls).toContain(`worldbook-delete:${managedName}`);
    expect(harness.adapter.state.bindings.additional).toEqual([]);
  });
});

describe('Retiring plan schema', () => {
  it('rejects a retiring plan whose target still installs a package', async () => {
    const harness = createHarness();
    const snapshot = await capture(harness);

    const parsed = workshopTavernApplyPlanSchemaV3.safeParse({ ...plan(snapshot.snapshotId), retire: true });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map(({ path }) => path)).toContainEqual(['retire']);
  });
});
