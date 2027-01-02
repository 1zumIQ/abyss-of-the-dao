import { BUNDLE_CORE_VERSION, builtinDlcDefinitions } from '@daoyuan/content/workshop-identity';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';
import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  WorkshopTavernUnsupportedPlanError,
  createWorkshopTavernSnapshotWriter,
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytes,
  measureWorkshopTavernSnapshotBytes,
  measureWorkshopTavernSnapshotWithRegexScope,
  workshopTavernApplyPlanSchemaV3,
  workshopTavernCapturedInstallationSummarySchemaV3,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  workshopTavernInstallationSummarySchemaV3,
  workshopTavernInstallationSummarySchemaV4,
  type WorkshopTavernSnapshot,
} from './contracts';
import { encodeWorkshopTavernSnapshotBytesV6 } from '@daoyuan/domain/tavern/testing/snapshot-writers';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from './character-regex-contract';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const registry = { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) } as const;
const CORE = 'daoyuan.core';
const SLOT = 'daoyuan.regex.玄天界低阶随机npc注入';

function release(packageId: string, version: string, seed: string) {
  return {
    packageId,
    version,
    artifactSha256: seed.repeat(64),
    releaseDocumentSha256: seed === 'f' ? 'e'.repeat(64) : 'f'.repeat(64),
  };
}

function evidenceOf(planRelease: ReturnType<typeof release>) {
  return {
    packageId: planRelease.packageId,
    version: planRelease.version,
    artifact: {
      sha256: planRelease.artifactSha256,
      byteLength: 10,
      mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
    },
    releaseDocumentSha256: planRelease.releaseDocumentSha256,
  };
}

const poolRelease = release('dlc:daoyuan.workshop_character_pool', '5.6.0', 'a');
const charactersRelease = release('mod:publisher.characters', '1.0.0', 'b');
const artRelease = release('mod:publisher.art', '1.0.0', 'c');
const declaration = (planRelease: ReturnType<typeof release>, entryId: string) => ({
  packageId: planRelease.packageId,
  version: planRelease.version,
  entryId,
});

const emptyScopes = () => ({
  packages: [],
  cardRegexes: [],
  primaryWorldbooks: [],
  cardScripts: [],
  replacements: [],
});

type PlanInput = z.input<typeof workshopTavernApplyPlanSchemaV3>;

/** The DLC alone: one patch of one built-in Regex, and the replacement it takes part in. */
function patchOnlyPlan(): PlanInput {
  return {
    kind: 'source-target',
    snapshotId: 'snapshot_0123456789',
    registry,
    evidence: [evidenceOf(poolRelease)],
    source: { ...emptyScopes() },
    target: {
      ...emptyScopes(),
      coreVersion: '5.6.0',
      packages: [{
        release: poolRelease,
        installationOwnership: 'automatic',
        contentVersion: 4,
        entries: [],
      }],
      replacements: [{
        target: { packageId: CORE, entryId: SLOT },
        kind: 'regex',
        declarations: [declaration(poolRelease, 'entry-slot-0')],
        contentSha256: '1'.repeat(64),
        write: 'reconcile',
      }],
    },
  };
}

/** An art MOD that appends an image to a Character another MOD adds. */
function packageTargetPlan(): PlanInput {
  const target = { packageId: charactersRelease.packageId, entryId: 'character-entry' };
  return {
    ...patchOnlyPlan(),
    evidence: [evidenceOf(charactersRelease), evidenceOf(artRelease)],
    target: {
      ...emptyScopes(),
      packages: [{
        release: charactersRelease,
        installationOwnership: 'automatic',
        contentVersion: 3,
        entries: [{ entryId: 'character-entry', kind: 'character', enabled: true, body: { mode: 'restore-signed' } }],
      }, {
        release: artRelease,
        installationOwnership: 'manual',
        contentVersion: 4,
        entries: [],
      }],
      replacements: [{
        target,
        kind: 'character',
        declarations: [declaration(artRelease, 'art-patch')],
        contentSha256: '2'.repeat(64),
        write: 'reconcile',
      }],
    },
  };
}

function issuesOf(plan: unknown) {
  return zodIssuesThrownBy(() => workshopTavernApplyPlanSchemaV3.parse(plan));
}

type MutablePlan = {
  evidence: unknown[];
  source: Record<string, unknown[]>;
  target: {
    packages: Array<Record<string, unknown> & { entries: unknown[] }>;
    replacements: Array<Record<string, unknown> & { declarations: unknown[] }>;
  } & Record<string, unknown[]>;
};

function edit(plan: PlanInput, change: (plan: MutablePlan) => void): PlanInput {
  const copy = structuredClone(plan) as unknown as MutablePlan;
  change(copy);
  return copy as unknown as PlanInput;
}

describe('plan V3 replacements', () => {
  it('admits a package that only patches built-in entries', () => {
    expect(workshopTavernApplyPlanSchemaV3.safeParse(patchOnlyPlan()).success).toBe(true);
  });

  it('admits a patch of an entry another target package adds', () => {
    expect(workshopTavernApplyPlanSchemaV3.safeParse(packageTargetPlan()).success).toBe(true);
  });

  it('rejects a target package that neither adds nor replaces an entry', () => {
    const plan = edit(patchOnlyPlan(), (draft) => {
      draft.target.replacements = [];
    });
    expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'packages', 0], 'custom'));
  });

  it.each([1, 2, 3])('rejects patches on a package tagged entry-content %i', (contentVersion) => {
    const plan = edit(patchOnlyPlan(), (draft) => {
      draft.target.packages[0]!.contentVersion = contentVersion;
    });
    expect(workshopTavernApplyPlanSchemaV3.safeParse(plan).success).toBe(false);
  });

  it('rejects a patch ID that repeats an added entry of its package', () => {
    const plan = edit(patchOnlyPlan(), (draft) => {
      draft.target.packages[0]!.entries = [
        { entryId: 'entry-slot-0', kind: 'regex', enabled: true, body: { mode: 'restore-signed' } },
      ];
    });
    expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'replacements', 0, 'declarations'], 'custom'));
  });

  it('rejects a patch of an entry of its own package', () => {
    const plan = edit(patchOnlyPlan(), (draft) => {
      const target = { packageId: poolRelease.packageId, entryId: 'own-entry' };
      draft.target.replacements[0]!.target = target;
    });
    expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'replacements', 0, 'declarations'], 'custom'));
  });

  it('rejects a target named by two replacements', () => {
    const plan = edit(patchOnlyPlan(), (draft) => {
      draft.target.replacements.push({ ...draft.target.replacements[0]!, declarations: [] , write: 'restore' });
    });
    expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'replacements', 1, 'target'], 'custom'));
  });

  it('rejects a target the captured Ledger records twice', () => {
    const recorded = {
      target: { packageId: CORE, entryId: SLOT },
      kind: 'regex',
      ownerVersion: '5.6.0',
      declarations: [declaration(poolRelease, 'entry-slot-0')],
    };
    const plan = edit(patchOnlyPlan(), (draft) => {
      draft.source.replacements = [recorded, recorded];
    });
    expect(issuesOf(plan)).toContainEqual(zodIssue(['source', 'replacements', 1, 'target'], 'custom'));
  });

  it.each([
    ['is not added by any target package', (draft: MutablePlan) => { draft.target.packages.splice(0, 1); }],
    ['has another kind', (draft: MutablePlan) => {
      draft.target.packages[0]!.entries = [
        { entryId: 'character-entry', kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } },
      ];
    }],
  ])('rejects a package target that %s', (_name, change) => {
    expect(issuesOf(edit(packageTargetPlan(), change)))
      .toContainEqual(zodIssue(['target', 'replacements', 0, 'target'], 'custom'));
  });

  it.each([
    ['the same patch twice', (draft: MutablePlan) => {
      draft.target.replacements[0]!.declarations.push(declaration(poolRelease, 'entry-slot-0'));
    }],
    ['a patch of another version of the package', (draft: MutablePlan) => {
      draft.target.replacements[0]!.declarations = [{ ...declaration(poolRelease, 'entry-slot-0'), version: '5.5.0' }];
    }],
  ])('rejects a replacement that names %s', (_name, change) => {
    expect(issuesOf(edit(patchOnlyPlan(), change)))
      .toContainEqual(zodIssue(['target', 'replacements', 0, 'declarations'], 'custom'));
  });

  describe('owner versions', () => {
    it('admits a card core version change while patches remain', () => {
      const plan = edit(patchOnlyPlan(), (draft) => {
        draft.source.replacements = [{
          target: { packageId: CORE, entryId: SLOT },
          kind: 'regex',
          ownerVersion: '5.5.0',
          declarations: [declaration(poolRelease, 'entry-slot-0')],
        }];
      });
      expect(workshopTavernApplyPlanSchemaV3.safeParse(plan).success).toBe(true);
    });

    it('requires one core version exactly when a built-in target is present', () => {
      const core = patchOnlyPlan();
      delete core.target.coreVersion;
      expect(issuesOf(core)).toContainEqual(zodIssue(['target', 'coreVersion'], 'custom'));
      const pkg = packageTargetPlan();
      pkg.target.coreVersion = '5.6.0';
      expect(issuesOf(pkg)).toContainEqual(zodIssue(['target', 'coreVersion'], 'custom'));
    });

    it('pins the card even when removing an all-off built-in DLC changes no switches', () => {
      const plan: PlanInput = {
        ...patchOnlyPlan(),
        evidence: [],
        source: { ...emptyScopes(), installedBuiltinDlcs: [builtinDlcDefinitions[0]!.packageId], coreVersion: BUNDLE_CORE_VERSION },
        target: { ...emptyScopes(), installedBuiltinDlcs: [], coreVersion: BUNDLE_CORE_VERSION },
      };
      expect(workshopTavernApplyPlanSchemaV3.parse(plan)).toEqual(plan);
      delete plan.target.coreVersion;
      expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'coreVersion'], 'custom'));
    });

    it('records automatic built-in DLCs only among the installed ones', () => {
      const [first, second] = builtinDlcDefinitions.map(({ packageId }) => packageId).sort();
      const plan: PlanInput = {
        ...patchOnlyPlan(),
        evidence: [],
        source: { ...emptyScopes(), installedBuiltinDlcs: [first!], automaticBuiltinDlcs: [first!], coreVersion: BUNDLE_CORE_VERSION },
        target: { ...emptyScopes(), installedBuiltinDlcs: [first!], automaticBuiltinDlcs: [first!], coreVersion: BUNDLE_CORE_VERSION },
      };
      expect(workshopTavernApplyPlanSchemaV3.parse(plan)).toEqual(plan);
      plan.target.automaticBuiltinDlcs = [second!];
      expect(issuesOf(plan)).toContainEqual(zodIssue(['target', 'automaticBuiltinDlcs'], 'custom'));
    });

    it('rejects a recorded package target whose owner version is not the recorded release', () => {
      const target = { packageId: charactersRelease.packageId, entryId: 'character-entry' };
      const plan = edit(packageTargetPlan(), (draft) => {
        draft.source.packages = [{
          release: charactersRelease,
          installationOwnership: 'automatic',
          contentVersion: 3,
          entries: [{ entryId: 'character-entry', kind: 'character', enabled: true }],
        }, {
          release: artRelease,
          installationOwnership: 'manual',
          contentVersion: 4,
          entries: [],
        }];
        draft.source.replacements = [{
          target,
          kind: 'character',
          ownerVersion: '0.9.0',
          declarations: [declaration(artRelease, 'art-patch')],
        }];
      });
      expect(issuesOf(plan)).toContainEqual(zodIssue(['source', 'replacements', 0, 'ownerVersion'], 'custom'));
    });
  });

  it.each([
    ['a provider', patchOnlyPlan, (draft: MutablePlan) => { draft.evidence = []; }],
    ['a package owner', packageTargetPlan, (draft: MutablePlan) => { draft.evidence.splice(0, 1); }],
  ])('requires plan evidence for %s', (_name, plan, change) => {
    expect(issuesOf(edit(plan(), change)))
      .toContainEqual(zodIssue(['target', 'replacements', 0, 'declarations'], 'custom'));
  });

  describe('restoring an original', () => {
    const restoring = (write: 'reconcile' | 'restore', recorded: boolean) => edit(patchOnlyPlan(), (draft) => {
      // The DLC is removed: the slot keeps no provider.
      draft.evidence = [];
      draft.target.packages = [];
      draft.target.replacements[0]!.declarations = [];
      draft.target.replacements[0]!.write = write;
      if (recorded) {
        draft.source.replacements = [{
          target: { packageId: CORE, entryId: SLOT },
          kind: 'regex',
          ownerVersion: '5.6.0',
          declarations: [declaration(poolRelease, 'entry-slot-0')],
        }];
      }
    });

    it('restores the original after the last recorded provider is removed', () => {
      expect(workshopTavernApplyPlanSchemaV3.safeParse(restoring('reconcile', true)).success).toBe(true);
    });

    it('restores the original on an explicit restore', () => {
      expect(workshopTavernApplyPlanSchemaV3.safeParse(restoring('restore', false)).success).toBe(true);
    });

    it('rejects reconciling a target without providers that no provider left', () => {
      expect(issuesOf(restoring('reconcile', false)))
        .toContainEqual(zodIssue(['target', 'replacements', 0, 'declarations'], 'custom'));
    });
  });

  it('counts patches and replacements in the plan entry closure', () => {
    const LIMIT = WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries;
    // The target holds one patch and one replacement: two logical entries.
    const withRecorded = (count: number) => edit(patchOnlyPlan(), (draft) => {
      draft.source.replacements = Array.from({ length: count }, (_, index) => ({
        target: { packageId: CORE, entryId: `daoyuan.regex.recorded_${index}` },
        kind: 'regex',
        ownerVersion: '5.6.0',
        declarations: [declaration(poolRelease, `recorded-${index}`)],
      }));
    });

    expect(workshopTavernApplyPlanSchemaV3.safeParse(withRecorded((LIMIT - 2) / 2)).success).toBe(true);
    expect(issuesOf(withRecorded(LIMIT / 2))).toContainEqual(zodIssue(['target'], 'custom'));
  });
});

describe('plan V3 switch scopes', () => {
  const cardRegex = {
    sourceId: 'source_00000001',
    entryId: SLOT,
    sourceIdentity: { id: '123e4567-e89b-42d3-a456-426614174001', scriptName: 'Random pool 0' },
    enabled: true,
  };
  const switched = (scope: 'cardRegexes' | 'primaryWorldbooks' | 'cardScripts', source: object, target: object) => ({
    ...patchOnlyPlan(),
    evidence: [],
    target: { ...emptyScopes(), [scope]: [target] },
    source: { ...emptyScopes(), [scope]: [source] },
  });

  it.each([
    ['cardRegexes', cardRegex],
    ['primaryWorldbooks', { sourceId: 'primary_0123456789', enabled: true }],
    ['cardScripts', { sourceId: 'script_0123456789', enabled: true }],
  ] as const)('accepts a %s switch that flips and rejects one that does not', (scope, state) => {
    expect(workshopTavernApplyPlanSchemaV3.safeParse(switched(scope, state, { ...state, enabled: false })).success)
      .toBe(true);
    expect(issuesOf(switched(scope, state, state))).toContainEqual(zodIssue(['target', scope, 0, 'enabled'], 'custom'));
  });

  it.each([
    ['entry ID', { entryId: 'daoyuan.regex.other' }],
    ['host identity', { sourceIdentity: { ...cardRegex.sourceIdentity, scriptName: 'Renamed' } }],
  ])('keeps a Card Regex %s through a switch', (_name, change) => {
    expect(issuesOf(switched('cardRegexes', cardRegex, { ...cardRegex, ...change, enabled: false })))
      .toContainEqual(zodIssue(['target', 'cardRegexes', 0], 'custom'));
  });

  it('carries no Card Regex body or implementation', () => {
    expect(workshopTavernApplyPlanSchemaV3.safeParse(switched('cardRegexes', cardRegex, {
      ...cardRegex,
      enabled: false,
      componentId: 'daoyuan.regex.workshop_character_injection',
    })).success).toBe(false);
  });

  it('rejects source and target scopes that name different switches', () => {
    expect(issuesOf(switched('primaryWorldbooks', { sourceId: 'primary_0123456789', enabled: true }, {
      sourceId: 'primary_9876543210', enabled: false,
    }))).toContainEqual(zodIssue(['target', 'primaryWorldbooks'], 'custom'));
  });
});

describe('frame Envelopes v3 and v4', () => {
  const base = { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce };
  const bytesReviver = (_key: string, item: unknown) => (
    typeof item === 'object' && item !== null && '$bytes' in item
      ? new Uint8Array((item as { $bytes: number[] }).$bytes)
      : item
  );
  const prepareApply = {
    ...base,
    type: 'prepare-apply' as const,
    actionId: 'action_0123456789',
    registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) },
    artifacts: [],
  };

  it.each([
    ['a replacement', patchOnlyPlan()],
    ['a switch without any packages', {
      ...patchOnlyPlan(),
      evidence: [],
      source: { ...emptyScopes(), primaryWorldbooks: [{ sourceId: 'primary_0123456789', enabled: true }] },
      target: { ...emptyScopes(), primaryWorldbooks: [{ sourceId: 'primary_0123456789', enabled: false }] },
    }],
  ])('always writes %s as v3', (_label, plan) => {
    const encoded = workshopTavernFrameMessageCodec.encode({
      ...prepareApply,
      plan: workshopTavernApplyPlanSchemaV3.parse(plan),
    });
    expect(encoded.schemaVersion).toBe(3);
    expect(workshopTavernFrameMessageCodec.decode(encoded).data.type).toBe('prepare-apply');
  });

  it.each(['source', 'target'] as const)('keeps explicit %s exclusions in frame v4 only', side => {
    const plan = { ...patchOnlyPlan(), evidence: [], source: emptyScopes(), target: emptyScopes() };
    const excluded = builtinDlcDefinitions[0]!.packageId;
    const membership = { coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs: [], excludedBuiltinDlcs: [excluded] };
    const message = { ...prepareApply, plan: { ...plan, [side]: { ...plan[side], ...membership } } };
    const encoded = workshopTavernFrameMessageCodec.encode(message);
    expect(encoded.schemaVersion).toBe(4);
    expect(workshopTavernFrameMessageCodec.decode(encoded).data).toEqual(message);
    expect(workshopTavernFrameMessageCodec.safeDecode({ ...encoded, schemaVersion: 3 }).success).toBe(false);
  });

  it('keeps writing maintenance commands as v2', () => {
    const inspect = { ...base, type: 'inspect-installations' as const, actionId: 'action_0123456789' };
    const encoded = workshopTavernFrameMessageCodec.encode(inspect);
    expect(encoded.schemaVersion).toBe(2);
    expect(workshopTavernFrameMessageCodec.decode(encoded).data).toEqual(inspect);
  });

  it('reads a v2 plan of ordinary switches as the equivalent plan V3', () => {
    // The v2 writer's shape: a component selection, a Card Regex state with
    // its component and body, and packages tagged with their entry content.
    const frameV2 = JSON.parse(`{"schemaVersion":2,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"prepare-apply","actionId":"action_0123456789","plan":{"kind":"source-target","snapshotId":"snapshot_0123456789","registry":{"trustDomain":"preview","generation":"1","indexSha256":"${'a'.repeat(64)}"},"evidence":[],"source":{"componentSelection":{"coreVersion":"5.6.0","cardManifestHash":"sha256:${'d'.repeat(64)}","selectedComponentIds":["daoyuan.realm.xuantian"]},"packages":[{"release":{"packageId":"mod:publisher.characters","version":"1.0.0","artifactSha256":"${'b'.repeat(64)}","releaseDocumentSha256":"${'f'.repeat(64)}"},"contentVersion":2,"entries":[{"entryId":"script-entry","kind":"script","enabled":true}]}],"cardRegexes":[{"sourceId":"source_00000001","entryId":"daoyuan.regex.ordinary","componentId":null,"sourceIdentity":{"id":"123e4567-e89b-42d3-a456-426614174001","scriptName":"Ordinary"},"enabled":true,"content":{"findRegex":"/foo/g","replaceString":"bar","trimStrings":[],"source":{"userInput":true,"aiOutput":false,"slashCommand":false,"worldInfo":false,"reasoning":false},"destination":{"display":true,"prompt":true},"runOnEdit":false,"minDepth":null,"maxDepth":null}}],"primaryWorldbooks":[],"cardScripts":[{"sourceId":"script_0123456789","enabled":false}]},"target":{"componentSelection":null,"packages":[],"cardRegexes":[{"sourceId":"source_00000001","entryId":"daoyuan.regex.ordinary","componentId":null,"sourceIdentity":{"id":"123e4567-e89b-42d3-a456-426614174001","scriptName":"Ordinary"},"enabled":false,"content":{"findRegex":"/foo/g","replaceString":"bar","trimStrings":[],"source":{"userInput":true,"aiOutput":false,"slashCommand":false,"worldInfo":false,"reasoning":false},"destination":{"display":true,"prompt":true},"runOnEdit":false,"minDepth":null,"maxDepth":null}}],"primaryWorldbooks":[],"cardScripts":[{"sourceId":"script_0123456789","enabled":true}]}},"registrySnapshot":{"descriptorBytes":{"$bytes":[1]},"indexBytes":{"$bytes":[2]}},"artifacts":[]}}`, bytesReviver) as unknown;
    const cardRegex = {
      sourceId: 'source_00000001',
      entryId: 'daoyuan.regex.ordinary',
      sourceIdentity: { id: '123e4567-e89b-42d3-a456-426614174001', scriptName: 'Ordinary' },
    };

    expect(workshopTavernFrameMessageCodec.decode(frameV2).data).toEqual({
      ...prepareApply,
      plan: {
        kind: 'source-target',
        snapshotId: 'snapshot_0123456789',
        registry,
        evidence: [],
        source: {
          ...emptyScopes(),
          packages: [{
            release: charactersRelease,
            contentVersion: 2,
            entries: [{ entryId: 'script-entry', kind: 'script', enabled: true }],
          }],
          cardRegexes: [{ ...cardRegex, enabled: true }],
          cardScripts: [{ sourceId: 'script_0123456789', enabled: false }],
        },
        target: {
          ...emptyScopes(),
          cardRegexes: [{ ...cardRegex, enabled: false }],
          cardScripts: [{ sourceId: 'script_0123456789', enabled: true }],
        },
      },
    });
  });

  it('rejects a v1 plan that switches the character-pool implementation', () => {
    const { members, componentIds } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
    const state = (index: number, componentId: string, entryId: string, replaceString: string) => ({
      sourceId: `source_0000000${index}`,
      entryId,
      componentId,
      sourceIdentity: { id: `123e4567-e89b-42d3-a456-42661417400${index}`, scriptName: `Random pool ${index}` },
      enabled: true,
      content: {
        findRegex: '/foo/g', replaceString, trimStrings: [],
        source: { userInput: true, aiOutput: false, slashCommand: false, worldInfo: false, reasoning: false },
        destination: { display: true, prompt: true }, runOnEdit: false, minDepth: null, maxDepth: null,
      },
    });
    const side = (cardRegexes: unknown[]) => ({
      componentSelection: null, packages: [], cardRegexes, primaryWorldbooks: [],
    });
    // The complete reviewed switch from the legacy to the Workshop implementation.
    const frameV1 = {
      schemaVersion: 1,
      data: {
        ...prepareApply,
        plan: {
          kind: 'source-target',
          snapshotId: 'snapshot_0123456789',
          registry,
          evidence: [],
          source: side(members.map((member, index) => state(index, componentIds.legacy, member.sourceEntryId, `legacy-${index}`))),
          target: side(members.map((member, index) => (
            state(index, componentIds.workshop, member.generatedEntryId, `workshop-${index}`)
          ))),
        },
      },
    };

    expect(() => workshopTavernFrameMessageCodec.decode(frameV1)).toThrow(WorkshopTavernUnsupportedPlanError);
  });
});

describe('Installation Ledger v5 replacement summary', () => {
  const installation = {
    installationId: '123e4567-e89b-42d3-a456-426614174000',
    revision: 3,
    registry,
    planHash: 'c'.repeat(64),
    packages: [{
      packageId: poolRelease.packageId,
      displayName: 'Character pool',
      installationOwnership: 'automatic' as const,
      version: poolRelease.version,
      artifactSha256: poolRelease.artifactSha256,
      releaseDocumentSha256: poolRelease.releaseDocumentSha256,
      // A package that only patches other entries keeps its Ledger identity.
      entries: [],
    }],
    replacements: [{
      target: { packageId: CORE, entryId: SLOT },
      kind: 'regex' as const,
      ownerVersion: '5.6.0',
      declarations: [declaration(poolRelease, 'entry-slot-0')],
    }],
  };

  it('records a patch-only package and the targets it patches', () => {
    expect(workshopTavernInstallationSummarySchemaV4.parse(installation)).toEqual(installation);
    expect(workshopTavernCapturedInstallationSummarySchemaV3.parse(installation)).toEqual(installation);
  });

  it('rejects a record without the owner version its content was computed from', () => {
    const { ownerVersion: _ownerVersion, ...unversioned } = installation.replacements[0]!;
    expect(workshopTavernInstallationSummarySchemaV4.safeParse({ ...installation, replacements: [unversioned] }).success)
      .toBe(false);
  });

  it('keeps Ledger v4 summaries free of replacements', () => {
    expect(workshopTavernInstallationSummarySchemaV3.safeParse(installation).success).toBe(false);
  });

  it('rejects a target recorded twice', () => {
    expect(zodIssuesThrownBy(() => workshopTavernInstallationSummarySchemaV4.parse({
      ...installation,
      replacements: [installation.replacements[0], {
        ...installation.replacements[0],
        declarations: [declaration(artRelease, 'art-patch')],
      }],
    }))).toContainEqual(zodIssue(['replacements', 1, 'target'], 'custom'));
  });

  it('rejects one declaration recorded for two targets', () => {
    expect(zodIssuesThrownBy(() => workshopTavernInstallationSummarySchemaV4.parse({
      ...installation,
      replacements: [installation.replacements[0], {
        ...installation.replacements[0],
        target: { packageId: CORE, entryId: 'daoyuan.regex.玄天界高阶随机npc注入' },
      }],
    }))).toContainEqual(zodIssue(['replacements', 1, 'declarations'], 'custom'));
  });

  it('rejects a recorded target without a provider', () => {
    expect(workshopTavernInstallationSummarySchemaV4.safeParse({
      ...installation,
      replacements: [{ ...installation.replacements[0], declarations: [] }],
    }).success).toBe(false);
  });
});

describe('snapshot Envelopes v7 and v8', () => {
  const snapshot = (installation: WorkshopTavernSnapshot['installation']): WorkshopTavernSnapshot => ({
    snapshotId: 'snapshot_0123456789',
    cardName: 'Character',
    installation,
    worldbookEntries: [],
    regexes: [],
    externalRegexes: [],
    scripts: [],
    unusableItems: [],
    coverage: {
      primaryWorldbook: true, managedWorldbooks: true, characterRegexes: true, globalRegexes: false,
      presetRegexes: false, runtime: false, extensions: false, regexExecution: false,
      characterScripts: true, scriptExecution: false,
    },
    environment: { runtime: null, extensions: [], regexExecution: null, scriptExecution: null },
    diagnostics: [],
  });
  const captured = (replacements: NonNullable<WorkshopTavernSnapshot['installation']>['replacements']) => ({
    installationId: '123e4567-e89b-42d3-a456-426614174000',
    revision: 3,
    registry,
    planHash: 'c'.repeat(64),
    packages: [],
    replacements,
  });
  const written = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as {
    schemaVersion: number;
    data: Record<string, unknown> & { installation: Record<string, unknown> | null };
  };

  it('reserves snapshot v8 for a recorded exclusion and measures its exact bytes', () => {
    const value = snapshot({
      ...captured([]), coreVersion: BUNDLE_CORE_VERSION, installedBuiltinDlcs: [],
      excludedBuiltinDlcs: [builtinDlcDefinitions[0]!.packageId],
    });
    const bytes = encodeWorkshopTavernSnapshotBytes(value);
    expect(written(bytes).schemaVersion).toBe(8);
    expect(measureWorkshopTavernSnapshotBytes(value)).toBe(bytes.byteLength);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(value);
  });

  it('preserves an explicitly empty set of bundles through v7 without replacements', () => {
    const value = snapshot({ ...captured([]), installedBuiltinDlcs: [] });
    const bytes = encodeWorkshopTavernSnapshotBytes(value);
    expect(written(bytes).schemaVersion).toBe(7);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(value);
    expect(measureWorkshopTavernSnapshotBytes(value)).toBe(bytes.byteLength);
  });

  it('writes and reads a recorded replacement as v7', () => {
    const value = snapshot(captured([{
      target: { packageId: CORE, entryId: SLOT },
      kind: 'regex',
      ownerVersion: '5.6.0',
      declarations: [declaration(poolRelease, 'entry-slot-0')],
    }]));
    const encode = createWorkshopTavernSnapshotWriter(value, measureWorkshopTavernSnapshotBytes(value));
    const bytes = encode();

    expect(written(bytes).schemaVersion).toBe(7);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(value);
    expect(measureWorkshopTavernSnapshotBytes(value)).toBe(bytes.byteLength);
    const transferred = structuredClone(bytes, { transfer: [bytes.buffer] });
    value.installation!.replacements.length = 0;
    expect(encode()).toEqual(transferred);
  });

  it.each([
    ['no installation', null],
    ['an installation without replacements', captured([])],
  ] as const)('writes a snapshot with %s as v6 bytes and reads them back', (_name, installation) => {
    const value = snapshot(installation);
    const bytes = encodeWorkshopTavernSnapshotBytes(value);
    const wire = written(bytes);

    expect(wire.schemaVersion).toBe(6);
    expect(wire.data.componentSelection).toBeNull();
    expect(wire.data.installation === null || !('replacements' in wire.data.installation)).toBe(true);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(value);
    expect(measureWorkshopTavernSnapshotBytes(value)).toBe(bytes.byteLength);
  });

  it.each([
    ['no installation', null, 6],
    ['an installation without replacements', captured([]), 6],
    ['an explicitly empty set of bundles', { ...captured([]), installedBuiltinDlcs: [] }, 7],
    ['a recorded replacement', captured([{
      target: { packageId: CORE, entryId: SLOT },
      kind: 'regex' as const,
      ownerVersion: '5.6.0',
      declarations: [declaration(poolRelease, 'entry-slot-0')],
    }]), 7],
  ] as const)('measures external Regex locators of a snapshot with %s into v7', (_name, installation, lowered) => {
    const before = snapshot(installation as WorkshopTavernSnapshot['installation']);
    expect(written(encodeWorkshopTavernSnapshotBytes(before)).schemaVersion).toBe(lowered);
    const locators = [
      { scope: 'global' as const, position: 1, id: 'global-a', name: 'Global A', enabled: true },
      { scope: 'global' as const, position: 3, id: 'global-b', name: null, enabled: false },
    ];
    const unusable = [{ scope: 'globalRegexes' as const, position: 2, id: null, name: null, enabled: null }];
    const after = { ...before, externalRegexes: locators, unusableItems: unusable,
      coverage: { ...before.coverage, globalRegexes: true } };
    const bytes = encodeWorkshopTavernSnapshotBytes(after);

    expect(written(bytes).schemaVersion).toBe(7);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(after);
    expect(measureWorkshopTavernSnapshotWithRegexScope(before, measureWorkshopTavernSnapshotBytes(before), locators, unusable))
      .toBe(bytes.byteLength);

    // A further scope extends a snapshot that already holds locators.
    const preset = [{ scope: 'preset' as const, position: 1, id: 'preset-a', name: 'Preset A', enabled: true }];
    const both = { ...after, externalRegexes: [...locators, ...preset],
      coverage: { ...after.coverage, presetRegexes: true } };
    expect(measureWorkshopTavernSnapshotWithRegexScope(after, bytes.byteLength, preset, []))
      .toBe(encodeWorkshopTavernSnapshotBytes(both).byteLength);
  });

  it('drops a component selection a v6 host captured', () => {
    const { replacements: _replacements, ...installation } = captured([]);
    const selection = {
      kind: 'component-selection',
      installationId: installation.installationId,
      revision: installation.revision,
      planHash: installation.planHash,
      coreVersion: '5.6.0',
      cardManifestHash: `sha256:${'d'.repeat(64)}`,
      selectedComponentIds: ['daoyuan.realm.xuantian'],
    };
    // The shipped v6 writer's bytes for a card with a saved selection.
    const bytes = encodeWorkshopTavernSnapshotBytesV6({ ...snapshot(null), installation, componentSelection: selection });

    expect(written(bytes).data.componentSelection).toEqual(selection);
    expect(decodeWorkshopTavernSnapshotBytes(bytes)).toEqual(snapshot(captured([])));
  });
});

describe('host message v12', () => {
  const failure = {
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'failure' as const,
    actionId: 'action_0123456789',
    code: 'verification-failed' as const,
    partial: false,
    evidence: {},
  };

  it.each([
    'replacement-target-unavailable',
    'replacement-original-unavailable',
    'replacement-patch-invalid',
    'replacement-conflict',
    'replacement-content-mismatch',
    'plan-unsupported',
  ] as const)('carries the %s reason only in v12', (reason) => {
    const message = {
      ...failure,
      diagnostic: { stage: 'apply-preflight' as const, field: 'replacements' as const, reason },
    };
    const encoded = workshopTavernHostMessageCodec.encode(message);

    expect(encoded.schemaVersion).toBe(12);
    expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data).toEqual(message);
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 11, data: message }).success).toBe(false);
  });

  it('carries the replacements field only in v12', () => {
    const message = { ...failure, diagnostic: { stage: 'apply-preflight' as const, field: 'replacements' as const } };
    expect(workshopTavernHostMessageCodec.encode(message).schemaVersion).toBe(12);
  });

  it.each([
    [9, { stage: 'apply-write', field: 'worldbook', reason: 'unexpected-error' }],
    [10, { stage: 'apply-write', field: 'worldbook', reason: 'conflict-cache-diverged' }],
    [11, { stage: 'target-materialization', field: 'character-scripts', reason: 'character-scripts-namesake' }],
  ] as const)('still writes a failure v%i represents at v%i', (schemaVersion, diagnostic) => {
    expect(workshopTavernHostMessageCodec.encode({ ...failure, diagnostic }).schemaVersion).toBe(schemaVersion);
  });
});
