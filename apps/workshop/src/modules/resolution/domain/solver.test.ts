import { describe, expect, it } from 'vitest';

import {
  resolverResponseDataSchemaV1,
  type ResolverRequestDataV1,
  type ResolverResponseDataV1,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV2,
  type TrustedPackageReleaseV2,
  type TrustedPackageV2,
} from './contracts';
import { resolveWorkshopConfiguration } from './solver';

type CardComponent = TrustedCardManifestV1['components'][number];
type AvailablePackage = Extract<TrustedPackageV2, { availability: 'available' }>;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const alphaId = `mod:${publisherId}.alpha` as const;
const betaId = `mod:${publisherId}.beta` as const;
const unknownId = `mod:${publisherId}.unknown` as const;
const softDeletedId = `mod:${publisherId}.deleted` as const;
const sharedId = 'dlc:daoyuan.shared' as const;
const componentId = 'daoyuan.worldbook.core' as const;
const cardManifestHash = `sha256:${'c'.repeat(64)}`;
const builtinEntryId = 'daoyuan.worldbook.core_lore';
const alphaEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const newAlphaEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const removedAlphaEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';

function artifact(character: string): string {
  return character.repeat(64);
}

function coreComponent(): CardComponent {
  return {
    id: 'daoyuan.core',
    required: true,
    dependencies: {},
    conflicts: {},
    entries: [],
  };
}

function optionalComponent(
  dependencies: Readonly<Record<string, string>> = {
    'daoyuan.core': '>=5.2.0 <6.0.0',
  },
): CardComponent {
  return {
    id: componentId,
    required: false,
    dependencies: { ...dependencies },
    conflicts: {},
    entries: [{
      entryId: builtinEntryId,
      kind: 'worldbook',
      defaultEnabled: true,
    }],
  };
}

function release(
  version: string,
  dependencies: Readonly<Record<string, string>>,
  options: Partial<Pick<
    TrustedPackageReleaseV2,
    'availability' | 'artifactSha256' | 'blobIds' | 'conflicts' | 'entries'
  >> = {},
): TrustedPackageReleaseV2 {
  return {
    availability: options.availability ?? 'available',
    version,
    artifactSha256: options.artifactSha256 ?? artifact(version[0] ?? 'a'),
    blobIds: options.blobIds ?? [],
    dependencies: { ...dependencies },
    conflicts: options.conflicts ?? {},
    entries: options.entries ?? [],
  };
}

function availablePackage(
  id: AvailablePackage['id'],
  type: AvailablePackage['type'],
  releases: readonly TrustedPackageReleaseV2[],
): AvailablePackage {
  return {
    availability: 'available',
    id,
    type,
    releases: [...releases],
  };
}

function snapshot(
  packages: readonly TrustedPackageV2[],
  components: readonly CardComponent[] = [coreComponent(), optionalComponent()],
): TrustedCatalogSnapshotDataV2 {
  return {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [...components],
    }],
    packages: [...packages],
  };
}

function request(
  packages: ResolverRequestDataV1['packages'],
  enabledComponentIds: ResolverRequestDataV1['enabledComponentIds'] = [],
  entryPolicies?: ResolverRequestDataV1['entryPolicies'],
  disabledPackages: ResolverRequestDataV1['disabledPackages'] = [],
  candidateSelections: ResolverRequestDataV1['candidateSelections'] = [],
  disabledComponentIds: ResolverRequestDataV1['disabledComponentIds'] = [],
): ResolverRequestDataV1 {
  return {
    cardDataName: '《道渊》v5.2',
    enabledComponentIds,
    disabledComponentIds,
    packages,
    candidateSelections,
    disabledPackages,
    entryPolicies: entryPolicies ?? [
      ...enabledComponentIds.map((ownerId) => ({
        ownerId,
        policy: { kind: 'reset-to-defaults' as const },
      })),
      ...packages.map(({ id: ownerId }) => ({
        ownerId,
        policy: { kind: 'reset-to-defaults' as const },
      })),
    ],
  };
}

function solve(
  resolverRequest: ResolverRequestDataV1,
  catalog: TrustedCatalogSnapshotDataV2,
): ResolverResponseDataV1 {
  return resolverResponseDataSchemaV1.parse(
    resolveWorkshopConfiguration(resolverRequest, catalog),
  );
}

function expectResolved(response: ResolverResponseDataV1) {
  if (response.status !== 'resolved') {
    throw new Error(`Expected a resolved response, received ${JSON.stringify(response.issues)}`);
  }
  return response;
}

function expectFailed(response: ResolverResponseDataV1) {
  if (response.status !== 'failed') {
    throw new Error('Expected a failed response');
  }
  return response;
}

describe('Workshop dependency solver', () => {
  it('keeps every component entry in the snapshot and disables closed owners', () => {
    const response = expectResolved(solve(request([]), snapshot([])));

    expect(response.components).toEqual([
      {
        id: 'daoyuan.core',
        required: true,
        enabled: true,
        effectiveVersion: '5.2.0',
      },
      {
        id: componentId,
        required: false,
        enabled: false,
        effectiveVersion: '5.2.0',
      },
    ]);
    expect(response.entryStates).toEqual([{
      owner: { kind: 'component', id: componentId },
      entryId: builtinEntryId,
      kind: 'worldbook',
      enabled: false,
    }]);
  });

  it('requires an explicit entry transition policy for every explicitly enabled owner', () => {
    const response = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [componentId],
      [],
    ), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: componentId,
        reason: 'missing_policy',
      }),
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: alphaId,
        reason: 'missing_policy',
      }),
    ]));
  });

  it('validates a complete component snapshot against its immutable manifest fingerprint', () => {
    const preserved = expectResolved(solve(request(
      [],
      [componentId],
      [{
        ownerId: componentId,
        policy: {
          kind: 'preserve-current',
          source: {
            kind: 'component',
            coreVersion: '5.2.0',
            cardManifestHash,
          },
          entries: [{ entryId: builtinEntryId, enabled: false }],
        },
      }],
    ), snapshot([])));
    expect(preserved.entryStates).toEqual(expect.arrayContaining([
      expect.objectContaining({ entryId: builtinEntryId, enabled: false }),
    ]));

    const stale = expectFailed(solve(request(
      [],
      [componentId],
      [{
        ownerId: componentId,
        policy: {
          kind: 'preserve-current',
          source: {
            kind: 'component',
            coreVersion: '5.2.0',
            cardManifestHash: `sha256:${'f'.repeat(64)}`,
          },
          entries: [],
        },
      }],
    ), snapshot([])));
    expect(stale.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'source_mismatch', ownerId: componentId }),
      expect.objectContaining({ reason: 'entry_set_mismatch', ownerId: componentId }),
    ]));
  });

  it('backtracks from a conflicting higher release to a lower valid release', () => {
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
          conflicts: { [componentId]: '^5.2.0' },
        }),
      ]),
    ]);
    const response = expectResolved(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [componentId],
    ), catalog));

    expect(response.packages[0]).toMatchObject({
      id: alphaId,
      version: '1.0.0',
      selection: {
        kind: 'constrained',
        rejectedHigherCandidates: [{
          version: '2.0.0',
          issues: [expect.objectContaining({ code: 'NODE_CONFLICT' })],
        }],
      },
    });
  });

  it('skips a higher yanked release without treating it as a rejected candidate', () => {
    const response = expectResolved(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
          availability: 'yanked',
        }),
      ]),
    ])));

    expect(response.packages).toEqual([
      expect.objectContaining({
        id: alphaId,
        version: '1.0.0',
        selection: { kind: 'highest-available' },
      }),
    ]);
    expect(JSON.stringify(response)).not.toContain('2.0.0');
  });

  it('rejects all-yanked packages and exact pins to yanked releases', () => {
    const yankedRelease = release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
      availability: 'yanked',
    });
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [yankedRelease]),
    ]);

    const unpinned = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), catalog));
    expect(unpinned.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'NO_COMPATIBLE_RELEASE', packageId: alphaId }),
    ]));

    const pinned = expectFailed(solve(request([{
      id: alphaId,
      selection: {
        kind: 'pin',
        version: yankedRelease.version,
        artifactSha256: yankedRelease.artifactSha256,
      },
    }]), catalog));
    expect(pinned.issues).toEqual([
      expect.objectContaining({
        code: 'PINNED_RELEASE_UNAVAILABLE',
        packageId: alphaId,
        version: '2.0.0',
      }),
    ]);
  });

  it('reports only available versions in range diagnostics', () => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '^3.0.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
          availability: 'yanked',
        }),
      ]),
    ])));
    const issue = response.issues.find((candidate) => (
      candidate.code === 'DEPENDENCY_RANGE_UNSATISFIED'
      && candidate.declaration.targetId === sharedId
    ));

    expect(issue).toMatchObject({ availableVersions: ['1.0.0'] });
  });

  it('auto-enables component dependencies at the exact installed core version', () => {
    const compatible = expectResolved(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [componentId]: '5.2.0' }),
      ]),
    ])));

    expect(compatible.components.find(({ id }) => id === componentId)).toMatchObject({
      enabled: true,
      effectiveVersion: '5.2.0',
    });
    expect(compatible.loadOrder.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      componentId,
      alphaId,
    ]);

    const incompatible = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ], [componentId]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [componentId]: '>=5.3.0 <6.0.0' }),
      ]),
    ])));
    const rangeIssue = incompatible.issues.find((issue) => (
      issue.code === 'DEPENDENCY_RANGE_UNSATISFIED'
    ));
    expect(rangeIssue).toMatchObject({
      availableVersions: ['5.2.0'],
    });
    if (!rangeIssue || rangeIssue.code !== 'DEPENDENCY_RANGE_UNSATISFIED') {
      throw new Error('Expected a component range issue');
    }
    expect(rangeIssue.dependencyPath).not.toEqual([]);
    expect(rangeIssue.dependencyPath[rangeIssue.dependencyPath.length - 1])
      .toEqual(rangeIssue.declaration);
  });

  it('intersects constraints discovered after a shared dependency was selected', () => {
    const catalog = snapshot([
      availablePackage(betaId, 'mod', [
        release('1.0.0', { [sharedId]: '>=1.5.0 <2.0.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [
        release('1.6.0', { 'daoyuan.core': '^5.2.0' }),
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '>=1.0.0 <3.0.0' }),
      ]),
    ]);
    const response = expectResolved(solve(request([
      { id: betaId, selection: { kind: 'solve' } },
      { id: alphaId, selection: { kind: 'solve' } },
    ]), catalog));
    const shared = response.packages.find(({ id }) => id === sharedId);

    expect(shared).toMatchObject({
      version: '1.6.0',
      selection: {
        kind: 'constrained',
        rejectedHigherCandidates: [{
          version: '2.0.0',
          issues: expect.arrayContaining([
            expect.objectContaining({ code: 'DEPENDENCY_RANGE_UNSATISFIED' }),
          ]),
        }],
      },
    });
    expect(response.loadOrder.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      sharedId,
      alphaId,
      betaId,
    ]);
  });

  it('uses candidate selections only for dependency candidates and ignores orphan selections', () => {
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '^1.0.0' }),
      ]),
      availablePackage(betaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
        release('1.1.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ]);
    const roots = [{ id: alphaId, selection: { kind: 'solve' as const } }];
    const baseline = expectResolved(solve(request(roots), catalog));
    const withOrphanSelection = expectResolved(solve(request(
      roots,
      [],
      undefined,
      [],
      [{
        id: betaId,
        selection: {
          kind: 'pin',
          version: '1.0.0',
          artifactSha256: artifact('1'),
        },
      }],
    ), catalog));
    const constrained = expectResolved(solve(request(
      roots,
      [],
      undefined,
      [],
      [{
        id: sharedId,
        selection: {
          kind: 'pin',
          version: '1.0.0',
          artifactSha256: artifact('1'),
        },
      }],
    ), catalog));

    expect(withOrphanSelection).toEqual(baseline);
    expect(withOrphanSelection.packages.some(({ id }) => id === betaId)).toBe(false);
    expect(constrained.packages.find(({ id }) => id === sharedId)).toMatchObject({
      version: '1.0.0',
      artifactSha256: artifact('1'),
      selection: { kind: 'pinned' },
    });
  });

  it('defaults new dependency entries and preserves declared state for a final dependency', () => {
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '^1.0.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          entries: [{
            entryId: newAlphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }],
        }),
      ]),
    ]);
    const reset = expectResolved(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), catalog));
    expect(reset.entryStates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        owner: { kind: 'package', id: sharedId },
        entryId: newAlphaEntryId,
        enabled: true,
      }),
    ]));

    const preserved = expectResolved(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: { kind: 'reset-to-defaults' },
      }, {
        ownerId: sharedId,
        policy: {
          kind: 'preserve-current',
          source: {
            kind: 'package',
            version: '1.0.0',
            artifactSha256: artifact('1'),
          },
          entries: [{ entryId: newAlphaEntryId, enabled: false }],
        },
      }],
    ), catalog));
    expect(preserved.entryStates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        owner: { kind: 'package', id: sharedId },
        entryId: newAlphaEntryId,
        enabled: false,
      }),
    ]));
  });

  it('rejects an entry policy whose owner is outside the final dependency graph', () => {
    const response = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: { kind: 'reset-to-defaults' },
      }, {
        ownerId: betaId,
        policy: { kind: 'reset-to-defaults' },
      }],
    ), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: betaId,
        reason: 'unexpected_policy',
      }),
    ]));
  });

  it('keeps each range issue attached to the declaration that caused it', () => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
      { id: betaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '>=1.0.0 <2.0.0' }),
      ]),
      availablePackage(betaId, 'mod', [
        release('1.0.0', { [sharedId]: '>=2.0.0 <3.0.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [
        release('1.5.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ])));
    const betaRangeIssue = response.issues.find((issue) => (
      issue.code === 'DEPENDENCY_RANGE_UNSATISFIED'
      && issue.declaration.declaredById === betaId
    ));

    expect(betaRangeIssue).toBeDefined();
    if (!betaRangeIssue || betaRangeIssue.code !== 'DEPENDENCY_RANGE_UNSATISFIED') {
      throw new Error('Expected beta range issue');
    }
    expect(betaRangeIssue.dependencyPath[betaRangeIssue.dependencyPath.length - 1])
      .toEqual(betaRangeIssue.declaration);
  });

  it.each([
    ['unknown', unknownId, []],
    ['soft-deleted', softDeletedId, [{
      availability: 'unavailable' as const,
      id: softDeletedId,
      type: 'mod' as const,
      reason: 'soft_deleted' as const,
      releases: [release('1.0.0', { 'daoyuan.core': '^5.2.0' })],
    }]],
  ])('reports a structured unavailable dependency for a %s target', (_, targetId, extras) => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [targetId]: '^1.0.0' }),
      ]),
      ...extras,
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'DEPENDENCY_TARGET_UNAVAILABLE',
        declaration: expect.objectContaining({ targetId }),
      }),
    ]));
  });

  it('rejects a pinned artifact hash mismatch precisely', () => {
    const response = expectFailed(solve(request([{
      id: alphaId,
      selection: {
        kind: 'pin',
        version: '1.0.0',
        artifactSha256: artifact('f'),
      },
    }]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('0.5.0', { 'daoyuan.core': '^5.2.0' }),
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          artifactSha256: artifact('a'),
        }),
      ]),
    ])));

    expect(response.issues).toEqual([
      expect.objectContaining({
        code: 'PINNED_RELEASE_UNAVAILABLE',
        reason: 'artifact_mismatch',
      }),
    ]);
  });

  it('treats a one-sided matching conflict as symmetric', () => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
      { id: betaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          conflicts: { [betaId]: '^1.0.0' },
        }),
      ]),
      availablePackage(betaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'NODE_CONFLICT' }),
    ]));
  });

  it('returns cycle diagnostics without silently dropping either requested node', () => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [release('1.0.0', { [betaId]: '^1.0.0' })]),
      availablePackage(betaId, 'mod', [release('1.0.0', { [alphaId]: '^1.0.0' })]),
    ])));

    const cycle = response.issues.find(({ code }) => code === 'DEPENDENCY_CYCLE');
    expect(cycle).toMatchObject({
      declarations: expect.arrayContaining([
        expect.objectContaining({ declaredById: alphaId, targetId: betaId }),
        expect.objectContaining({ declaredById: betaId, targetId: alphaId }),
      ]),
    });
  });

  it('rejects a rootless component closure', () => {
    const response = expectFailed(solve(request([
      { id: alphaId, selection: { kind: 'solve' } },
    ]), snapshot([
      availablePackage(alphaId, 'mod', [release('1.0.0', { [componentId]: '^5.2.0' })]),
    ], [coreComponent(), optionalComponent({})])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'CORE_UNREACHABLE', nodeId: componentId }),
      expect.objectContaining({ code: 'CORE_UNREACHABLE', nodeId: alphaId }),
    ]));
  });

  it('returns an identical result for request, package, release, and component permutations', () => {
    const packages = [
      availablePackage(alphaId, 'mod', [release('1.0.0', { [sharedId]: '^1.0.0' })]),
      availablePackage(betaId, 'mod', [release('1.0.0', { [sharedId]: '^1.0.0' })]),
      availablePackage(sharedId, 'dlc', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }),
        release('1.1.0', { 'daoyuan.core': '^5.2.0' }),
      ]),
    ];
    const requested = [
      { id: alphaId, selection: { kind: 'solve' as const } },
      { id: betaId, selection: { kind: 'solve' as const } },
    ];
    const canonical = solve(request(requested, [componentId]), snapshot(packages));
    const permuted = solve(
      request([...requested].reverse(), [componentId]),
      snapshot(
        [...packages].reverse().map((packageRecord) => packageRecord.availability === 'available'
          ? { ...packageRecord, releases: [...packageRecord.releases].reverse() }
          : packageRecord),
        [optionalComponent(), coreComponent()],
      ),
    );

    expect(permuted).toEqual(canonical);
  });

  it('honors an exact pin and never silently upgrades it', () => {
    const lowArtifact = artifact('1');
    const response = expectResolved(solve(request([{
      id: alphaId,
      selection: {
        kind: 'pin',
        version: '1.0.0',
        artifactSha256: lowArtifact,
      },
    }]), snapshot([
      availablePackage(alphaId, 'mod', [
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
          artifactSha256: artifact('2'),
        }),
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          artifactSha256: lowArtifact,
          entries: [{
            entryId: alphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }],
        }),
      ]),
    ])));

    expect(response.packages).toEqual([
      expect.objectContaining({
        id: alphaId,
        version: '1.0.0',
        artifactSha256: lowArtifact,
        selection: { kind: 'pinned' },
      }),
    ]);
  });

  it('keeps an exact yanked historical package out of the graph and disables its entries', () => {
    const disabledRelease = release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
      availability: 'yanked',
      entries: [{
        entryId: alphaEntryId,
        kind: 'worldbook',
        defaultEnabled: true,
      }],
    });
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [disabledRelease]),
    ]);
    const response = expectResolved(solve(request(
      [],
      [],
      undefined,
      [{
        id: alphaId,
        version: disabledRelease.version,
        artifactSha256: disabledRelease.artifactSha256,
      }],
    ), catalog));

    expect(response.packages).toEqual([]);
    expect(response.disabledPackages).toEqual([{
      id: alphaId,
      type: 'mod',
      version: '1.0.0',
      artifactSha256: disabledRelease.artifactSha256,
      blobIds: [],
    }]);
    expect(response.loadOrder).toEqual([{ kind: 'component', id: 'daoyuan.core' }]);
    expect(response.entryStates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        owner: { kind: 'package', id: alphaId },
        entryId: alphaEntryId,
        enabled: false,
      }),
    ]));

    const stale = expectFailed(solve(request(
      [],
      [],
      undefined,
      [{ id: alphaId, version: '1.0.0', artifactSha256: artifact('f') }],
    ), catalog));
    expect(stale.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ownerId: alphaId,
        reason: 'disabled_source_unavailable',
      }),
    ]));
  });

  it('can retain an exact disabled selection from a soft-deleted package', () => {
    const disabledRelease = release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
      entries: [{
        entryId: alphaEntryId,
        kind: 'worldbook',
        defaultEnabled: true,
      }],
    });
    const response = expectResolved(solve(request(
      [],
      [],
      undefined,
      [{
        id: alphaId,
        version: disabledRelease.version,
        artifactSha256: disabledRelease.artifactSha256,
      }],
    ), snapshot([{
      availability: 'unavailable',
      id: alphaId,
      type: 'mod',
      reason: 'soft_deleted',
      releases: [disabledRelease],
    }])));

    expect(response.disabledPackages).toEqual([
      expect.objectContaining({ id: alphaId, version: '1.0.0' }),
    ]);
    expect(response.entryStates).toEqual(expect.arrayContaining([
      expect.objectContaining({ entryId: alphaEntryId, enabled: false }),
    ]));
  });

  it('fails instead of silently re-enabling an explicitly disabled dependency', () => {
    const sharedRelease = release('1.0.0', { 'daoyuan.core': '^5.2.0' });
    const response = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      undefined,
      [{
        id: sharedId,
        version: sharedRelease.version,
        artifactSha256: sharedRelease.artifactSha256,
      }],
    ), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [sharedId]: '^1.0.0' }),
      ]),
      availablePackage(sharedId, 'dlc', [sharedRelease]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: sharedId,
        reason: 'disabled_dependency_required',
      }),
    ]));
  });

  it('fails instead of silently re-enabling an explicitly disabled CardComponent', () => {
    const response = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      undefined,
      [],
      [],
      [componentId],
    ), snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { [componentId]: '^5.2.0' }),
      ]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: componentId,
        reason: 'disabled_dependency_required',
        dependencyPath: [expect.objectContaining({
          declaredById: alphaId,
          targetId: componentId,
        })],
      }),
    ]));
  });

  it('fails before initial expansion when a manifest-required component is disabled', () => {
    const requiredComponent = { ...optionalComponent(), required: true };
    const response = expectFailed(solve(request(
      [],
      [],
      undefined,
      [],
      [],
      [componentId],
    ), snapshot([], [coreComponent(), requiredComponent])));

    expect(response.issues).toEqual([
      expect.objectContaining({
        code: 'ENTRY_STATE_MISMATCH',
        ownerId: componentId,
        reason: 'disabled_dependency_required',
        decisionTrail: [],
        dependencyPath: [],
      }),
    ]);
  });

  it('preserves only a complete snapshot of the exact selected source', () => {
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          entries: [{
            entryId: alphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }, {
            entryId: newAlphaEntryId,
            kind: 'regex',
            defaultEnabled: true,
          }],
        }),
      ]),
    ]);
    const preserved = expectResolved(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: {
          kind: 'preserve-current',
          source: {
            kind: 'package',
            version: '1.0.0',
            artifactSha256: artifact('1'),
          },
          entries: [
            { entryId: alphaEntryId, enabled: false },
            { entryId: newAlphaEntryId, enabled: true },
          ],
        },
      }],
    ), catalog));

    expect(preserved.entryStates.filter(({ owner }) => owner.id === alphaId)).toEqual([
      expect.objectContaining({ entryId: alphaEntryId, enabled: false }),
      expect.objectContaining({ entryId: newAlphaEntryId, enabled: true }),
    ]);

    const reset = expectResolved(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{ ownerId: alphaId, policy: { kind: 'reset-to-defaults' } }],
    ), catalog));
    expect(reset.entryStates.filter(({ owner }) => owner.id === alphaId)).toEqual([
      expect.objectContaining({ entryId: alphaEntryId, enabled: true }),
      expect.objectContaining({ entryId: newAlphaEntryId, enabled: true }),
    ]);
  });

  it('migrates an exact old release by stable entry ID', () => {
    const catalog = snapshot([
      availablePackage(alphaId, 'mod', [
        release('0.5.0', { 'daoyuan.core': '^5.2.0' }, {
          entries: [{
            entryId: alphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }],
        }),
        release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
          entries: [{
            entryId: alphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }, {
            entryId: removedAlphaEntryId,
            kind: 'regex',
            defaultEnabled: true,
          }],
        }),
        release('2.0.0', { 'daoyuan.core': '^5.2.0' }, {
          entries: [{
            entryId: alphaEntryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }, {
            entryId: newAlphaEntryId,
            kind: 'regex',
            defaultEnabled: true,
          }],
        }),
      ]),
    ]);
    const response = expectResolved(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: {
          kind: 'migrate-package-release',
          fromVersion: '1.0.0',
          fromArtifactSha256: artifact('1'),
          entries: [
            { entryId: alphaEntryId, enabled: false },
            { entryId: removedAlphaEntryId, enabled: true },
          ],
        },
      }],
    ), catalog));

    expect(response.packages[0]).toMatchObject({ version: '2.0.0' });
    expect(response.entryStates.filter(({ owner }) => owner.id === alphaId)).toEqual([
      expect.objectContaining({ entryId: alphaEntryId, enabled: false }),
      expect.objectContaining({ entryId: newAlphaEntryId, enabled: true }),
    ]);
    expect(response.entryStates.some(({ entryId }) => entryId === removedAlphaEntryId))
      .toBe(false);

    const missingSource = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: {
          kind: 'migrate-package-release',
          fromVersion: '1.0.0',
          fromArtifactSha256: artifact('f'),
          entries: [
            { entryId: alphaEntryId, enabled: false },
            { entryId: removedAlphaEntryId, enabled: true },
          ],
        },
      }],
    ), catalog));
    expect(missingSource.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'migration_source_unavailable' }),
    ]));

    const incompleteSource = expectFailed(solve(request(
      [{ id: alphaId, selection: { kind: 'solve' } }],
      [],
      [{
        ownerId: alphaId,
        policy: {
          kind: 'migrate-package-release',
          fromVersion: '1.0.0',
          fromArtifactSha256: artifact('1'),
          entries: [{ entryId: alphaEntryId, enabled: false }],
        },
      }],
    ), catalog));
    expect(incompleteSource.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'entry_set_mismatch' }),
    ]));

    for (const selection of [{
      kind: 'pin' as const,
      version: '1.0.0',
      artifactSha256: artifact('1'),
    }, {
      kind: 'pin' as const,
      version: '0.5.0',
      artifactSha256: artifact('0'),
    }]) {
      const notNewer = expectFailed(solve(request(
        [{ id: alphaId, selection }],
        [],
        [{
          ownerId: alphaId,
          policy: {
            kind: 'migrate-package-release',
            fromVersion: '1.0.0',
            fromArtifactSha256: artifact('1'),
            entries: [
              { entryId: alphaEntryId, enabled: false },
              { entryId: removedAlphaEntryId, enabled: true },
            ],
          },
        }],
      ), catalog));
      expect(notNewer.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ reason: 'migration_target_not_newer' }),
      ]));
    }
  });
});
