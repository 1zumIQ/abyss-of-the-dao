import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { describe, expect, it } from 'vitest';

import {
  deepFreezeLocalPreviewValue,
  localPreviewResolutionReasonSchemaV1,
  type LocalPreviewResolutionReasonV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

import {
  localPreviewViewModelAccessibleNodeTitle,
  localPreviewViewModelNodeTitle,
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
    schemaVersion: 1,
    kind: 'presence',
    nodeId: SOURCE_ID,
    requirement: 'hard-pin',
    allowedVersions: ['1.0.0'],
  }, {
    schemaVersion: 1,
    kind: 'dependency',
    sourceNodeId: SOURCE_ID,
    sourceVersions: ['1.0.0'],
    targetNodeId: TARGET_ID,
    ranges: ['^2.0.0'],
    allowedVersions: ['2.0.0'],
  }, {
    schemaVersion: 1,
    kind: 'conflict',
    sourceNodeId: SOURCE_ID,
    sourceVersion: '1.0.0',
    targetNodeId: TARGET_ID,
    range: '^2.0.0',
    targetVersions: ['2.0.0'],
  }, {
    schemaVersion: 1,
    kind: 'no-versions',
    nodeId: TARGET_ID,
    allowedVersions: [],
  }, {
    schemaVersion: 1,
    kind: 'dependency-cycle',
    nodeIds: [SOURCE_ID, TARGET_ID, COMPONENT_ID],
  }];
}

describe('createLocalPreviewResolutionExplanationsV1', () => {
  it('turns every current resolver reason into readable constraint facts', () => {
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: reasons(),
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [TARGET_ID],
      componentExclusions: [],
      registryIndex: registryIndex(),
    });

    expect(explanations).toEqual(expect.arrayContaining([
      expect.stringMatching(/第一版角色扩展.*locked to v1\.0\.0.*retain this version/),
      expect.stringMatching(/第一版角色扩展.*v1\.0\.0 requires.*依赖扩展.*matching \^2\.0\.0.*依赖扩展.*scheduled for removal/),
      expect.stringMatching(/第一版角色扩展.*v1\.0\.0 conflicts with.*依赖扩展.*v2\.0\.0.*range \^2\.0\.0.*cannot both be retained/),
      expect.stringMatching(/依赖扩展.*scheduled for removal.*will not select a version/),
      expect.stringMatching(/第一版角色扩展.*依赖扩展.*角色池组件.*dependency cycle/),
    ]));
  });

  it('uses names from a hard pin or the reason version set instead of the latest release', () => {
    const index = registryIndex();
    const pinned = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        schemaVersion: 1,
        kind: 'no-versions',
        nodeId: SOURCE_ID,
        allowedVersions: [],
      }],
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: index,
    });
    const multiple = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        schemaVersion: 1,
        kind: 'dependency',
        sourceNodeId: SOURCE_ID,
        sourceVersions: ['1.0.0', '2.0.0'],
        targetNodeId: TARGET_ID,
        ranges: ['^2.0.0'],
        allowedVersions: ['2.0.0'],
      }],
      hardPins: [],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: index,
    });

    expect(pinned).toEqual([
      expect.stringMatching(/第一版角色扩展.*locked v1\.0\.0.*unavailable.*current dependency requirements/),
    ]);
    expect(multiple).toEqual([
      expect.stringMatching(/第一版角色扩展.*v1\.0\.0.*v2\.0\.0 requires.*依赖扩展.*matching \^2\.0\.0.*v2\.0\.0 matches.*cannot satisfy the other current selections/),
    ]);
    expect([...pinned, ...multiple].join('')).not.toContain('第三版角色扩展');
  });

  it('keeps truncated Registry titles as well-formed Unicode', () => {
    const boundaryTitle = `${'甲'.repeat(94)}😀后续名称`;
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        schemaVersion: 1,
        kind: 'no-versions',
        nodeId: SOURCE_ID,
        allowedVersions: [],
      }],
      hardPins: [{ packageId: SOURCE_ID, version: '1.0.0' }],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: registryIndexWithTitles(boundaryTitle, '依赖扩展'),
    });

    expect(explanations).toHaveLength(1);
    expect(isWellFormedUnicode(explanations[0] ?? '')).toBe(true);
    expect(explanations[0]).toMatch(/is unavailable under the current dependency requirements\.$/u);
  });

  it('preserves the decisive conclusion when legal facts fill the text budget', () => {
    const longRange = Array.from(
      { length: 16 },
      (_, index) => `>=1.0.${index}`,
    ).join(' || ');
    const index = registryIndexWithTitles('来源扩展'.repeat(30), '目标扩展'.repeat(30));
    const dependency = localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: 1,
      kind: 'dependency',
      sourceNodeId: SOURCE_ID,
      sourceVersions: ['1.0.0', '1.0.1', '1.0.2'],
      targetNodeId: TARGET_ID,
      ranges: [longRange],
      allowedVersions: ['2.0.0', '2.0.1', '2.0.2'],
    });
    const conflict = localPreviewResolutionReasonSchemaV1.parse({
      schemaVersion: 1,
      kind: 'conflict',
      sourceNodeId: SOURCE_ID,
      sourceVersion: '1.0.0',
      targetNodeId: TARGET_ID,
      range: longRange,
      targetVersions: ['2.0.0', '2.0.1', '2.0.2'],
    });

    const dependencyText = createLocalPreviewResolutionExplanationsV1({
      reasons: [dependency],
      hardPins: [],
      hardExclusions: [TARGET_ID],
      componentExclusions: [],
      registryIndex: index,
    })[0] ?? '';
    const conflictText = createLocalPreviewResolutionExplanationsV1({
      reasons: [conflict],
      hardPins: [],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: index,
    })[0] ?? '';

    expect(dependencyText.length).toBeLessThanOrEqual(280);
    expect(conflictText.length).toBeLessThanOrEqual(280);
    expect(isWellFormedUnicode(dependencyText)).toBe(true);
    expect(isWellFormedUnicode(conflictText)).toBe(true);
    expect(dependencyText).toMatch(/is scheduled for removal\.$/u);
    expect(conflictText).toMatch(/they cannot both be retained\.$/u);
  });

  it('keeps the explanation projection bounded without changing domain reasons', () => {
    const manyReasons = Array.from({ length: 7 }, (_, index) => ({
      schemaVersion: 1 as const,
      kind: 'presence' as const,
      nodeId: `dlc:daoyuan.missing_${index}`,
      requirement: 'hard-pin' as const,
      allowedVersions: [`1.0.${index}`],
    }));
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: manyReasons,
      hardPins: [],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: registryIndex(),
    });

    expect(manyReasons).toHaveLength(7);
    expect(explanations).toHaveLength(6);
    expect(explanations.at(-1)).toBe("Another 2 dependency requirements are hidden.");
  });

  it('uses a readable fallback instead of leaking an unknown machine ID', () => {
    const unknownId = 'mod:pub_v1_cccccccccccccccccccccccccccccccc.unknown';
    const explanations = createLocalPreviewResolutionExplanationsV1({
      reasons: [{
        schemaVersion: 1,
        kind: 'no-versions',
        nodeId: unknownId,
        allowedVersions: [],
      }],
      hardPins: [],
      hardExclusions: [],
      componentExclusions: [],
      registryIndex: registryIndex(),
    });

    expect(explanations).toEqual([
      expect.stringMatching(/Unrecognized extension.*has no available version/u),
    ]);
    expect(explanations[0]).not.toContain(unknownId);
  });
});

describe('localPreviewViewModelNodeTitle', () => {
  it('uses the latest pinned display name while a package or component version is pending', () => {
    const index = registryIndex();

    expect(localPreviewViewModelNodeTitle('package', SOURCE_ID, null, index))
      .toBe('第三版角色扩展');
    expect(localPreviewViewModelNodeTitle('component', COMPONENT_ID, null, index))
      .toBe('角色池组件');
  });

  it('distinguishes a withdrawn package from an unknown package', () => {
    const index = registryIndex();

    expect(localPreviewViewModelAccessibleNodeTitle(
      'package',
      WITHDRAWN_ID,
      null,
      index,
    )).toBe("Withdrawn extension");
    expect(localPreviewViewModelAccessibleNodeTitle(
      'package',
      WITHDRAWN_ID,
      '1.0.0',
      index,
    )).toBe("Withdrawn extension");
  });
});
