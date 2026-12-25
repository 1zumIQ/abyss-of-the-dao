import { translate, type Locale } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import type { LocalPreviewDiagnosticOverlayViewModelV1, LocalPreviewResolutionExplanationV1 } from '@daoyuan/previewer/view-model';
import { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/projection';

import { plainDiagnosticEvidence, plainDiagnosticText } from '../../../testing/diagnostic-text';
import { localPreviewDiagnosticFindingCopy } from './diagnostic-copy';
import { localPreviewNodeLabelText } from './node-label-text';

const UNKNOWN_PACKAGE_ID =
  'mod:pub_v1_cccccccccccccccccccccccccccccccc.unknown_extension';

function actualState(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'e'.repeat(64)}`,
    closureStatus: 'complete',
    core: {
      kind: 'core',
      id: 'daoyuan.core',
      version: '5.3.0',
      entries: [],
      entryGroups: [],
      diagnostics: [],
    },
    packages: [{
      kind: 'package',
      id: UNKNOWN_PACKAGE_ID,
      packageType: 'mod',
      installationOwnership: 'manual',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available',
      }],
      entries: [],
      diagnostics: [],
    }],
    diagnostics: [],
  }) as LocalPreviewActualStateV1;
}

function registryIndex(): VerifiedPinnedRegistryIndexV1 {
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: {
      bytes: new Uint8Array([0x7b]),
      byteLength: 1,
      sha256: '1'.repeat(64),
      canonicalJson: '{}',
    },
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [],
        entries: [],
      }],
      packages: [],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

type TestMod = Readonly<{
  id: string;
  name: string;
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}>;

function relationProjection(
  mods: readonly TestMod[],
  options: Readonly<{
    cardContext?: 'exact' | 'unsupported-card';
    resolution?: LocalPreviewProposalStateV1['resolution'];
  }> = {},
) {
  const unsupported = options.cardContext === 'unsupported-card';
  const actual = deepFreezeLocalPreviewValue({
    ...actualState(),
    cardContext: options.cardContext ?? 'exact',
    coreVersion: unsupported ? null : '5.3.0',
    core: unsupported ? null : actualState().core,
    packages: mods.map(({ id }) => ({ ...actualState().packages[0]!, id })),
  });
  const index = deepFreezeLocalPreviewValue({
    ...registryIndex(),
    current: {
      schemaVersion: 2,
      cardManifests: [{
        coreVersion: '5.3.0',
        components: [],
        entries: [],
      }],
      packages: mods.map((mod) => ({
        packageId: mod.id,
        availability: 'available',
        releases: [{
          version: '1.0.0',
          displayName: mod.name,
          dependencies: mod.dependencies ?? {},
          conflicts: mod.conflicts ?? {},
        }],
      })),
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
  const initial = createLocalPreviewProposalStateV1(actual);
  return createLocalPreviewProjectionV1({
    registryIndex: index,
    actual,
    proposalState: options.resolution ? { ...initial, resolution: options.resolution } : initial,
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map(),
    sessionRevision: 1,
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    missingActualReason: 'pending-card-context',
  });
}

type Projection = ReturnType<typeof relationProjection>;

/** Every finding's words in one block, in reading order, as Checks lays them out. */
function findingsText(
  projection: Readonly<{
    graph: Parameters<typeof localPreviewDiagnosticFindingCopy>[1];
    overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  }>,
  locale: Locale = 'en',
): string {
  const t = (key: keyof typeof localPreviewGraphMessages.en, params?: Parameters<typeof translate>[3]) => (
    translate(localPreviewGraphMessages, locale, key, params)
  );
  return projection.overlay.items.map((item) => {
    const copy = localPreviewDiagnosticFindingCopy(item, projection.graph, locale, t);
    return [
      copy.category,
      copy.title,
      ...copy.affected.map(({ name }) => name),
      ...copy.relations.map(({ text }) => plainDiagnosticText(text)),
      copy.explanationsIntro,
      ...copy.explanations.map(plainDiagnosticText),
      copy.guidance,
      ...copy.details.map(plainDiagnosticEvidence),
    ].filter(Boolean).join('\n');
  }).join('\n\n');
}

function relationsText(projection: Projection, locale: Locale = 'en'): readonly string[] {
  const t = (key: keyof typeof localPreviewGraphMessages.en, params?: Parameters<typeof translate>[3]) => (
    translate(localPreviewGraphMessages, locale, key, params)
  );
  return projection.overlay.items.flatMap((item) => (
    localPreviewDiagnosticFindingCopy(item, projection.graph, locale, t).relations.map(({ text }) => plainDiagnosticText(text))
  ));
}

describe('diagnostic finding copy from projected relations', () => {
  it('lists all known incompatible MOD versions even when the solver only explains one', () => {
    const mods = Array.from({ length: 7 }, (_, index): TestMod => ({
      id: `mod:daoyuan.incompatible_${index}`,
      name: `MOD ${index + 1}`,
      dependencies: { 'daoyuan.core': `~5.${index + 4}.0` },
    }));
    const projection = relationProjection(mods, {
      resolution: {
        status: 'unsatisfiable',
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        incompleteReason: null,
        reasons: [{
          kind: 'dependency',
          sourceNodeId: mods[0]!.id,
          sourceVersions: ['1.0.0'],
          targetNodeId: 'daoyuan.core',
          ranges: ['~5.4.0'],
          allowedVersions: [],
        }],
      },
    });

    const relations = relationsText(projection);
    for (const [index, mod] of mods.entries()) {
      expect(relations).toContainEqual(expect.stringMatching(new RegExp(`${mod.name} v1\\.0\\.0.*Core.*~5\\.${index + 4}\\.0.*v5\\.3\\.0`, 'u')));
    }
    expect(relationsText(projection, 'zh')).toContainEqual(expect.stringMatching(/MOD 7 v1\.0\.0.*需要核心.*~5\.10\.0.*v5\.3\.0/u));
  });

  it('keeps a historical component declaration beside the core it constrains on this card', () => {
    const projection = relationProjection([{
      id: 'mod:daoyuan.realm_bound',
      name: 'Realm MOD',
      dependencies: { 'daoyuan.realm.xuantian': '^5.4.0' },
    }]);
    expect(relationsText(projection)).toContainEqual(expect.stringMatching(
      /Realm MOD v1\.0\.0 requires .*Core.*\^5\.4\.0.*card component daoyuan\.realm\.xuantian.*Core/u,
    ));
    expect(relationsText(projection, 'zh')).toContainEqual(expect.stringContaining('daoyuan.realm.xuantian'));
  });

  it('names the signed injection component and the DLC it means before that DLC is selected', () => {
    const component = 'daoyuan.regex.workshop_character_injection';
    const projection = relationProjection([{
      id: 'mod:daoyuan.pool_bound', name: 'Pool MOD', dependencies: { [component]: '^5.3.0' },
    }]);
    const t = (key: keyof typeof localPreviewGraphMessages.en) => translate(localPreviewGraphMessages, 'en', key);
    const relations = relationsText(projection).join('\n');
    expect(relations).toContain(`Pool MOD v1.0.0 requires ${t('injection.name')} ^5.3.0, which is not selected.`);
    expect(relations).toContain(component);
    expect(relations).not.toContain(t('graph.accessible.unrecognizedTarget'));
  });

  it('names independent and overlapping conflict pairs with both matching declaration directions', () => {
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A',
      conflicts: { 'mod:daoyuan.b': '^1.0.0', 'mod:daoyuan.c': '~1.0.0' },
    }, {
      id: 'mod:daoyuan.b', name: 'MOD B', conflicts: { 'mod:daoyuan.a': '>=1.0.0' },
    }, {
      id: 'mod:daoyuan.c', name: 'MOD C', conflicts: { 'mod:daoyuan.d': '^1.0.0' },
    }, {
      id: 'mod:daoyuan.d', name: 'MOD D', conflicts: { 'mod:daoyuan.c': '>=2.0.0' },
    }]);

    const relations = relationsText(projection);
    const reciprocal = relations.find((text) => /MOD A v1\.0\.0.*MOD B v1\.0\.0.*\^1\.0\.0/u.test(text));
    expect(reciprocal).toMatch(/MOD B v1\.0\.0.*MOD A v1\.0\.0.*>=1\.0\.0/u);
    expect(relations).toContainEqual(expect.stringMatching(/MOD A v1\.0\.0.*MOD C v1\.0\.0.*~1\.0\.0/u));
    expect(relations).toContainEqual(expect.stringMatching(/MOD C v1\.0\.0.*MOD D v1\.0\.0.*\^1\.0\.0/u));
    expect(relations.join('\n')).not.toMatch(/>=2\.0\.0/u);
  });

  it('identifies a missing dependency without inventing a selected version or exposing its ID', () => {
    const missingId = 'mod:daoyuan.not_installed';
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A', dependencies: { [missingId]: '^2.0.0' },
    }]);

    const relations = relationsText(projection).join('\n');
    expect(relations).toMatch(/MOD A v1\.0\.0.*\^2\.0\.0.*not selected/u);
    expect(relations).not.toContain(missingId);
  });

  it('keeps unverified core relations out of confirmed issues while naming verified MOD conflicts', () => {
    const projection = relationProjection([{
      id: 'mod:daoyuan.a', name: 'MOD A',
      dependencies: { 'daoyuan.core': '~5.4.0' },
      conflicts: { 'mod:daoyuan.b': '^1.0.0' },
    }, { id: 'mod:daoyuan.b', name: 'MOD B' }], { cardContext: 'unsupported-card' });

    const relations = relationsText(projection).join('\n');
    expect(relations).toMatch(/MOD A v1\.0\.0.*conflicts with MOD B v1\.0\.0/u);
    expect(relations).not.toMatch(/Core|~5\.4\.0/u);
  });

  it('localizes projected explanations and impact labels without exposing package IDs', () => {
    const actual = actualState();
    const initial = createLocalPreviewProposalStateV1(actual);
    const proposalState = deepFreezeLocalPreviewValue({
      ...initial,
      resolution: {
        status: 'unsatisfiable' as const,
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE' as const],
        incompleteReason: null,
        reasons: [{
          kind: 'no-versions' as const,
          nodeId: UNKNOWN_PACKAGE_ID,
          allowedVersions: [],
        }],
      },
    });
    const projection = createLocalPreviewProjectionV1({
      registryIndex: registryIndex(),
      actual,
      proposalState,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      missingActualReason: 'pending-card-context',
    });

    const english = findingsText(projection);
    expect(english).toMatch(/Unrecognized extension.*has no available version/u);
    expect(english).not.toContain(UNKNOWN_PACKAGE_ID);

    const chinese = findingsText(projection, 'zh');
    expect(chinese).toMatch(/未识别的扩展.*没有可选版本/u);
    expect(chinese).not.toMatch(/Unrecognized|available version/u);
    expect(chinese).not.toContain(UNKNOWN_PACKAGE_ID);
  });

  it('keeps a graphless removed package ID out of the projected adjustment name', () => {
    const projection = createLocalPreviewProjectionV1({
      registryIndex: registryIndex(),
      actual: actualState(),
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map([[UNKNOWN_PACKAGE_ID, {
        operation: 'remove' as const,
        version: null,
      }]]),
      sessionRevision: 1,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      missingActualReason: 'pending-card-context',
    });

    const items = projection.diff.groups.flatMap((group) => group.items);
    const t = (key: keyof typeof localPreviewWorkspaceMessages.en) => translate(localPreviewWorkspaceMessages, 'en', key);
    expect(items.map((item) => localPreviewNodeLabelText(item.label, t))).toEqual(['Unrecognized extension']);
  });
});

const NODES = [{
  nodeId: 'package:one',
  label: { kind: 'named' as const, name: '春日主题包' },
  versions: { actual: '1.0.0', proposed: '1.0.0' },
}, {
  nodeId: 'package:two',
  label: { kind: 'named' as const, name: '夜间主题包' },
  versions: { actual: '1.0.0', proposed: '1.0.0' },
}, {
  nodeId: 'package:other',
  label: { kind: 'named' as const, name: '旧版扩展' },
  versions: { actual: '1.0.0', proposed: '1.0.0' },
}] as const;

function overlayFixture(items: LocalPreviewDiagnosticOverlayViewModelV1['items']) {
  const overlay: LocalPreviewDiagnosticOverlayViewModelV1 = {
    state: 'blocked',
    ariaLive: 'polite',
    items,
  };
  const graph = {
    nodes: NODES,
    edges: [],
    unresolvedRelations: [],
    replacements: [],
    verdict: { status: 'verdict' as const, verdict: 'invalid' as const, reason: null, diagnosticCodes: [] },
  };
  return { overlay, graph };
}

const removedDependencyExplanation: LocalPreviewResolutionExplanationV1 = {
  kind: 'dependency',
  source: { nodeId: 'package:one', label: { kind: 'named', name: '春日主题包' } },
  sourceVersions: { items: ['1.0.0'], total: 1 },
  target: { nodeId: 'package:two', label: { kind: 'named', name: '夜间主题包' } },
  ranges: { items: ['^2.0.0'], total: 1 },
  targetRemoved: true,
  matchingVersions: { items: [], total: 0 },
};

describe('diagnostic finding copy', () => {
  it('writes resolution explanations and their guidance in the active locale', () => {
    const fixture = overlayFixture([{
      code: 'DEPENDENCY_UNSATISFIABLE',
      severity: 'blocked',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [removedDependencyExplanation, {
        kind: 'no-versions',
        node: { nodeId: 'package:unknown', label: { kind: 'unrecognized', subject: 'package' } },
        lockedVersion: null,
        removed: false,
      }],
    }]);

    const english = findingsText(fixture);
    expect(english).toContain('春日主题包 v1.0.0 requires 夜间主题包 matching ^2.0.0, but 夜间主题包 is scheduled for removal.');
    expect(english).toContain('Change versions, restore required items, or adjust the selection.');
    const chinese = findingsText(fixture, 'zh');
    expect(chinese).toContain('春日主题包 v1.0.0 需要夜间主题包满足 ^2.0.0，但夜间主题包已准备移除。');
    expect(chinese).toContain(translate(localPreviewGraphMessages, 'zh', 'explanation.noVersions.none', { node: localPreviewExplorerMessages.zh['node.unrecognized.package'] }));
  });

  it('names each finding with its user-facing category and the content it affects', () => {
    const fixture = overlayFixture([{
      code: 'DECLARED_CONFLICT',
      severity: 'blocked',
      nodeIds: ['package:one', 'package:two'],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    }, {
      code: 'UNAVAILABLE_PACKAGE_RELEASE',
      severity: 'blocked',
      nodeIds: ['package:other'],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    }, {
      code: 'MODIFIED_LOCAL_CONTENT',
      severity: 'warning',
      nodeIds: NODES.map(({ nodeId }) => nodeId),
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    }, {
      code: 'EXTERNAL_SCOPE_UNVERIFIED',
      severity: 'warning',
      nodeIds: [],
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [],
    }]);

    const text = findingsText(fixture);
    for (const words of ['Enabled content conflicts', 'Unavailable versions selected', 'Dependencies', 'Content status', 'Check coverage']) {
      expect(text).toContain(words);
    }
    expect(text).toContain('春日主题包\n夜间主题包\n旧版扩展');
  });

  it('marks the items a line names, by their name in the graph, and lists only the others as affected', () => {
    const fixture = overlayFixture([{
      code: 'DEPENDENCY_UNSATISFIABLE',
      severity: 'blocked',
      nodeIds: NODES.map(({ nodeId }) => nodeId),
      edgeIds: [],
      unresolvedRelationIds: [],
      details: [],
      omittedDetailCount: 0,
      explanations: [removedDependencyExplanation],
    }]);
    const copy = localPreviewDiagnosticFindingCopy(fixture.overlay.items[0]!, fixture.graph, 'en', (key, params) => (
      translate(localPreviewGraphMessages, 'en', key, params)
    ));
    expect(copy.explanations[0]!.filter((part) => typeof part === 'object')).toEqual([
      { kind: 'item', nodeId: 'package:one', text: '春日主题包' },
      { kind: 'code', text: 'v1.0.0' },
      { kind: 'item', nodeId: 'package:two', text: '夜间主题包' },
      { kind: 'code', text: '^2.0.0' },
      { kind: 'item', nodeId: 'package:two', text: '夜间主题包' },
    ]);
    expect(copy.affected).toEqual([{ nodeId: 'package:other', name: '旧版扩展' }]);
  });
});
