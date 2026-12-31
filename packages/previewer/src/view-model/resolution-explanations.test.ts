import { builtinDlcDefinitions, injectionId } from '@daoyuan/content/workshop-identity';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { describe, expect, it } from 'vitest';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import {
  localPreviewResolutionReasonSchemaV1,
  type LocalPreviewResolutionReasonV1,
} from '@daoyuan/previewer/domain/resolution-reason';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import {
  localPreviewViewModelNodeLabel,
} from './shared';
import { createLocalPreviewResolutionExplanationsV1 } from './resolution-explanations';

const SOURCE_ID = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.character_extension';
const TARGET_ID = 'mod:pub_v1_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.required_extension';
const WITHDRAWN_ID = 'dlc:daoyuan.withdrawn_extension';
const COMPONENT_ID = 'daoyuan.regex.workshop_character_injection';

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
        coreVersion: '5.2.0',
        components: [],
      }, {
        coreVersion: '5.3.0',
        components: [{
          id: COMPONENT_ID,
          displayName: '角色池组件',
          dependencies: {},
          conflicts: {},
        }],
      }],
      packages: [{
        packageId: SOURCE_ID,
        availability: 'available',
        releases: [{ version: '3.0.0', displayName: '第三版角色扩展' }, {
          version: '2.0.0',
          displayName: '第二版角色扩展',
        }, {
          version: '1.0.0',
          displayName: '第一版角色扩展',
        }],
      }, {
        packageId: TARGET_ID,
        availability: 'available',
        releases: [{ version: '2.0.0', displayName: '依赖扩展' }],
      }, {
        packageId: WITHDRAWN_ID,
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: 'f'.repeat(64) },
          dependencies: {},
          conflicts: {},
        }],
      }],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

function registryIndexWithTitles(
  sourceTitle: string,
  targetTitle: string,
): VerifiedPinnedRegistryIndexV1 {
  const index = registryIndex();
  return deepFreezeLocalPreviewValue({
    ...index,
    current: {
      ...index.current,
      packages: index.current.packages.map((pkg) => {
        if (pkg.availability !== 'available') return pkg;
        const displayName = pkg.packageId === SOURCE_ID
          ? sourceTitle
          : pkg.packageId === TARGET_ID
            ? targetTitle
            : null;
        return displayName === null
          ? pkg
          : {
              ...pkg,
              releases: pkg.releases.map((release) => ({
                ...release,
                displayName,
              })),
            };
      }),
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

function reasons(): readonly LocalPreviewResolutionReasonV1[] {
  return [{
    kind: 'presence',
    nodeId: SOURCE_ID,
    requirement: 'hard-pin',
    allowedVersions: ['1.0.0'],
  }, {
    kind: 'dependency',
    sourceNodeId: SOURCE_ID,
    sourceVersions: ['1.0.0'],
    targetNodeId: TARGET_ID,
    ranges: ['^2.0.0'],
    allowedVersions: ['2.0.0'],
  }, {
    kind: 'conflict',
    sourceNodeId: SOURCE_ID,
    sourceVersion: '1.0.0',
    targetNodeId: TARGET_ID,
    range: '^2.0.0',
    targetVersions: ['2.0.0'],
  }, {
    kind: 'no-versions',
    nodeId: TARGET_ID,
    allowedVersions: [],
  }, {
    kind: 'dependency-cycle',
    nodeIds: [SOURCE_ID, TARGET_ID, 'daoyuan.core'],
  }, {
    kind: 'release-ineligible',
    nodeId: SOURCE_ID,
    version: '2.0.0',
    componentIds: [COMPONENT_ID],
  }];
}

describe('createLocalPreviewResolutionExplanationsV1', () => {
  it('preserves every current resolver reason as locale-neutral constraint facts', () => {
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: reasons(),
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [TARGET_ID],
      registryIndex: registryIndex(),
    });

    expect(explanations).toEqual([{
      kind: 'locked',
      node: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      version: '1.0.0',
    }, {
      kind: 'dependency',
      source: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      sourceVersions: { items: ['1.0.0'], total: 1 },
      target: { nodeId: `package:${TARGET_ID}`, label: { kind: 'named', name: '依赖扩展' } },
      ranges: { items: ['^2.0.0'], total: 1 },
      targetRemoved: true,
      matchingVersions: { items: ['2.0.0'], total: 1 },
    }, {
      kind: 'conflict',
      source: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      sourceVersion: '1.0.0',
      target: { nodeId: `package:${TARGET_ID}`, label: { kind: 'named', name: '依赖扩展' } },
      targetVersions: { items: ['2.0.0'], total: 1 },
      range: '^2.0.0',
    }, {
      kind: 'no-versions',
      node: { nodeId: `package:${TARGET_ID}`, label: { kind: 'named', name: '依赖扩展' } },
      lockedVersion: null,
      removed: true,
    }, {
      kind: 'cycle',
      nodes: [
        { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
        { nodeId: `package:${TARGET_ID}`, label: { kind: 'named', name: '依赖扩展' } },
        { nodeId: 'core:daoyuan.core', label: { kind: 'core' } },
      ],
      total: 3,
    }, {
      // A historical release that conflicts with a card component was never a candidate.
      kind: 'ineligible',
      node: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      version: '2.0.0',
      components: { items: [COMPONENT_ID], total: 1 },
    }]);
  });

  it('uses names from a hard pin or the reason version set instead of the latest release', () => {
    const index = registryIndex();
    const pinned = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        kind: 'no-versions',
        nodeId: SOURCE_ID,
        allowedVersions: [],
      }],
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [],
      registryIndex: index,
    });
    const multiple = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        kind: 'dependency',
        sourceNodeId: SOURCE_ID,
        sourceVersions: ['1.0.0', '2.0.0'],
        targetNodeId: TARGET_ID,
        ranges: ['^2.0.0'],
        allowedVersions: ['2.0.0'],
      }],
      hardPins: [],
      hardExclusions: [],
      registryIndex: index,
    });

    expect(pinned).toEqual([{
      kind: 'no-versions',
      node: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      lockedVersion: '1.0.0',
      removed: false,
    }]);
    expect(multiple).toEqual([{
      kind: 'dependency',
      source: { nodeId: `package:${SOURCE_ID}`, label: { kind: 'named', name: '第一版角色扩展' } },
      sourceVersions: { items: ['1.0.0', '2.0.0'], total: 2 },
      target: { nodeId: `package:${TARGET_ID}`, label: { kind: 'named', name: '依赖扩展' } },
      ranges: { items: ['^2.0.0'], total: 1 },
      targetRemoved: false,
      matchingVersions: { items: ['2.0.0'], total: 1 },
    }]);
  });

  it('keeps truncated Registry titles as well-formed Unicode', () => {
    const boundaryTitle = `${'甲'.repeat(54)}😀后续名称`;
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        kind: 'no-versions',
        nodeId: SOURCE_ID,
        allowedVersions: [],
      }],
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [],
      registryIndex: registryIndexWithTitles(boundaryTitle, '依赖扩展'),
    });

    expect(explanations).toHaveLength(1);
    const explanation = explanations[0];
    if (explanation?.kind !== 'no-versions' || explanation.node.label.kind !== 'named') {
      throw new Error('Expected a named unavailable-version explanation');
    }
    expect(explanation.node.label.name.length).toBeLessThanOrEqual(56);
    expect(explanation.node.label.name).toContain('…');
    expect(isWellFormedUnicode(explanation.node.label.name)).toBe(true);
    expect(explanation.lockedVersion).toBe('1.0.0');
  });

  it('bounds long facts while preserving removal and conflict evidence', () => {
    const longRange = Array.from(
      { length: 16 },
      (_, index) => `>=1.0.${index}`,
    ).join(' || ');
    const index = registryIndexWithTitles('来源扩展'.repeat(30), '目标扩展'.repeat(30));
    const dependency = localPreviewResolutionReasonSchemaV1.parse({
      kind: 'dependency',
      sourceNodeId: SOURCE_ID,
      sourceVersions: ['1.0.0', '1.0.1', '1.0.2'],
      targetNodeId: TARGET_ID,
      ranges: [longRange],
      allowedVersions: ['2.0.0', '2.0.1', '2.0.2'],
    });
    const conflict = localPreviewResolutionReasonSchemaV1.parse({
      kind: 'conflict',
      sourceNodeId: SOURCE_ID,
      sourceVersion: '1.0.0',
      targetNodeId: TARGET_ID,
      range: longRange,
      targetVersions: ['2.0.0', '2.0.1', '2.0.2'],
    });

    const dependencyExplanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [dependency],
      hardPins: [],
      hardExclusions: [TARGET_ID],
      registryIndex: index,
    });
    const conflictExplanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [conflict],
      hardPins: [],
      hardExclusions: [],
      registryIndex: index,
    });
    const dependencyExplanation = dependencyExplanations[0];
    const conflictExplanation = conflictExplanations[0];
    if (dependencyExplanation?.kind !== 'dependency' || conflictExplanation?.kind !== 'conflict') {
      throw new Error('Expected dependency and conflict explanations');
    }
    expect(dependencyExplanation.targetRemoved).toBe(true);
    expect(dependencyExplanation.ranges.total).toBe(1);
    expect(dependencyExplanation.ranges.items[0]).toContain('…');
    expect(dependencyExplanation.ranges.items[0]?.length).toBeLessThanOrEqual(40);
    expect(conflictExplanation.range).toContain('…');
    expect(conflictExplanation.range.length).toBeLessThanOrEqual(40);
    expect(dependencyExplanation.matchingVersions).toEqual({
      items: ['2.0.0', '2.0.1', '2.0.2'], total: 3,
    });
    expect(conflictExplanation.sourceVersion).toBe('1.0.0');
    expect(conflictExplanation.targetVersions).toEqual({
      items: ['2.0.0', '2.0.1', '2.0.2'], total: 3,
    });
  });

  it('keeps the explanation projection bounded without changing domain reasons', () => {
    const manyReasons = deepFreezeLocalPreviewValue(Array.from({ length: 7 }, (_, index) => ({
      kind: 'presence' as const,
      nodeId: `dlc:daoyuan.missing_${index}`,
      requirement: 'hard-pin' as const,
      allowedVersions: [`1.0.${index}`],
    })));
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: manyReasons,
      hardPins: [],
      hardExclusions: [],
      registryIndex: registryIndex(),
    });

    expect(manyReasons).toHaveLength(7);
    expect(explanations).toHaveLength(6);
    expect(explanations.at(-1)).toEqual({ kind: 'hidden', count: 2 });
  });

  it('labels an unrecognized package without its machine ID', () => {
    const unknownId = 'mod:pub_v1_cccccccccccccccccccccccccccccccc.unknown';
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        kind: 'no-versions',
        nodeId: unknownId,
        allowedVersions: [],
      }],
      hardPins: [],
      hardExclusions: [],
      registryIndex: registryIndex(),
    });

    expect(explanations).toEqual([{
      kind: 'no-versions',
      node: { nodeId: `package:${unknownId}`, label: { kind: 'unrecognized', subject: 'package' } },
      lockedVersion: null,
      removed: false,
    }]);
  });
});

describe('localPreviewViewModelNodeLabel', () => {
  it('labels the card’s core for the UI to name', () => {
    expect(localPreviewViewModelNodeLabel('core', 'daoyuan.core', '5.3.0', registryIndex())).toEqual({ kind: 'core' });
  });

  it('labels the card’s Workshop Injection for the UI to name', () => {
    expect(localPreviewViewModelNodeLabel('package', injectionId, '5.2.0', registryIndex())).toEqual({ kind: 'injection' });
  });

  it('labels built-in DLCs when their version is unresolved', () => {
    const index = registryIndex();
    expect(localPreviewViewModelNodeLabel('package', injectionId, null, index)).toEqual({ kind: 'injection' });
    const statusbar = builtinDlcDefinitions.find(({ packageId }) => packageId === 'dlc:daoyuan.mvu_statusbar')!;
    expect(localPreviewViewModelNodeLabel('package', statusbar.packageId, null, index))
      .toEqual({ kind: 'named', name: statusbar.displayName });
  });

  it('uses the latest pinned display name while a package version is pending, and a historical component’s own name', () => {
    const index = registryIndex();

    expect(localPreviewViewModelNodeLabel('package', SOURCE_ID, null, index))
      .toEqual({ kind: 'named', name: '第三版角色扩展' });
    expect(localPreviewViewModelNodeLabel('component', COMPONENT_ID, null, index))
      .toEqual({ kind: 'named', name: '角色池组件' });
  });

  it('preserves an authored name that equals its machine ID', () => {
    const index = registryIndexWithTitles(SOURCE_ID, TARGET_ID);
    expect(localPreviewViewModelNodeLabel('package', SOURCE_ID, '1.0.0', index))
      .toEqual({ kind: 'named', name: SOURCE_ID });
  });

  it('distinguishes a withdrawn package from an unknown package', () => {
    const index = registryIndex();

    expect(localPreviewViewModelNodeLabel(
      'package',
      WITHDRAWN_ID,
      null,
      index,
    )).toEqual({ kind: 'unrecognized', subject: 'withdrawn-package' });
    expect(localPreviewViewModelNodeLabel(
      'package',
      WITHDRAWN_ID,
      '1.0.0',
      index,
    )).toEqual({ kind: 'unrecognized', subject: 'withdrawn-package' });
  });
});
