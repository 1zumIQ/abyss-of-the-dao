import { registeredCardHash } from '@daoyuan/content/workshop-identity';
import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

import {
  resolverResponseDataSchema,
  type ResolverRequest,
  type ResolverResponse,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV2,
  type TrustedPackageReleaseV2,
  type TrustedPackageV2,
} from './contracts';
import { prepareWorkshopCatalog } from './solver';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const alphaId = `mod:${publisherId}.alpha` as const;
const omegaId = `mod:${publisherId}.omega` as const;
const betaId = 'dlc:daoyuan.beta' as const;
const zetaId = 'dlc:daoyuan.zeta' as const;
const missingId = `mod:${publisherId}.missing` as const;
const poolDlcId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const legacyInjectionId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
const workshopInjectionId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const artifactA = 'a'.repeat(64);
const artifactB = 'b'.repeat(64);
const artifactC = 'c'.repeat(64);

type PackageId = TrustedPackageV2['id'];

function manifest(
  coreVersion: string,
  frozenComponents: TrustedCardManifestV1['components'] = [],
): TrustedCardManifestV1 {
  return {
    coreVersion,
    cardManifestHash: registeredCardHash(coreVersion)!,
    components: [{
      id: 'daoyuan.core',
      required: true,
      dependencies: {},
      conflicts: {},
      entries: [],
    }, ...frozenComponents],
  };
}

function release(
  version: string,
  dependencies: Readonly<Record<string, string>> = { 'daoyuan.core': '^5.2.0' },
  options: Partial<TrustedPackageReleaseV2> = {},
): TrustedPackageReleaseV2 {
  return {
    availability: 'available',
    version,
    artifactSha256: version === '2.0.0' ? artifactB : artifactA,
    blobIds: [],
    dependencies,
    conflicts: {},
    contentVersion: 1,
    entries: [],
    ...options,
  };
}

function availablePackage(id: PackageId, releases: TrustedPackageReleaseV2[]): TrustedPackageV2 {
  return {
    availability: 'available',
    id,
    type: id.startsWith('dlc:') ? 'dlc' : 'mod',
    releases,
  };
}

/** The official character-pool DLC: one release per exact core, version = core. */
function catalog(
  packages: TrustedPackageV2[] = [],
  options: Readonly<{
    coreVersions?: readonly string[];
    frozenComponents?: TrustedCardManifestV1['components'];
  }> = {},
): TrustedCatalogSnapshotDataV2 {
  return {
    cardManifests: (options.coreVersions ?? ['5.2.0'])
      .map((coreVersion) => manifest(coreVersion, options.frozenComponents)),
    packages,
  };
}

function request(overrides: Partial<ResolverRequest> = {}): ResolverRequest {
  return {
    coreVersion: '5.2.0',
    packages: [],
    candidateSelections: [],
    excludedPackageIds: [],
    ...overrides,
  };
}

const solve = (...ids: PackageId[]): ResolverRequest['packages'] => ids.map((id) => ({
  id,
  selection: { kind: 'solve' },
}));

function resolve(
  resolverRequest: ResolverRequest,
  trustedCatalog: TrustedCatalogSnapshotDataV2,
): ResolverResponse {
  return resolverResponseDataSchema.parse(
    prepareWorkshopCatalog(trustedCatalog).resolve(resolverRequest).response,
  );
}

function expectResolved(response: ResolverResponse) {
  expect(response.status).toBe('resolved');
  if (response.status !== 'resolved') throw new Error('Expected resolved response');
  return response;
}

function expectFailed(response: ResolverResponse) {
  expect(response.status).toBe('failed');
  if (response.status !== 'failed') throw new Error('Expected failed response');
  return response;
}

describe('Workshop installation resolver', () => {
  it('selects only the fixed core for an empty installation request', () => {
    const response = expectResolved(resolve(request(), catalog()));

    expect(response.core).toEqual({
      id: 'daoyuan.core',
      version: '5.2.0',
      cardManifestHash: manifest('5.2.0').cardManifestHash,
    });
    expect(response.packages).toEqual([]);
    expect(response.loadOrder).toEqual([{ kind: 'core', id: 'daoyuan.core' }]);
  });

  it('reads past the components a catalog frozen before the single core still lists', () => {
    const response = expectResolved(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0')]),
    ], {
      frozenComponents: [{
        id: 'daoyuan.realm.xuantian',
        required: false,
        dependencies: { [missingId]: '^1.0.0' },
        conflicts: { [alphaId]: '*' },
        entries: [{ entryId: 'daoyuan.worldbook.玄天界', kind: 'worldbook', defaultEnabled: false }],
      }],
    })));

    expect(response.packages.map(({ id }) => id)).toEqual([alphaId]);
    expect(response.loadOrder).toEqual([
      { kind: 'core', id: 'daoyuan.core' },
      { kind: 'package', id: alphaId },
    ]);
  });

  it('loads the core first, then DLCs, then MODs, each by binary ID', () => {
    const response = expectResolved(resolve(request({
      packages: solve(omegaId, zetaId, alphaId, betaId),
    }), catalog([
      availablePackage(omegaId, [release('1.0.0')]),
      availablePackage(alphaId, [release('1.0.0')]),
      availablePackage(zetaId, [release('1.0.0')]),
      availablePackage(betaId, [release('1.0.0')]),
    ])));

    expect(response.loadOrder).toEqual([
      { kind: 'core', id: 'daoyuan.core' },
      { kind: 'package', id: betaId },
      { kind: 'package', id: zetaId },
      { kind: 'package', id: alphaId },
      { kind: 'package', id: omegaId },
    ]);
  });

  it('fails a release whose conflict on the core matches the fixed core version', () => {
    const response = expectFailed(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', undefined, { conflicts: { 'daoyuan.core': '^5.2.0' } })]),
    ])));

    expect(response.issues).toContainEqual(expect.objectContaining({
      code: 'NODE_CONFLICT',
      declarations: [{ declaredById: alphaId, targetId: 'daoyuan.core', range: '^5.2.0' }],
    }));
  });

  it('keeps a release whose conflict on the core excludes the fixed core version', () => {
    const response = expectResolved(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', undefined, { conflicts: { 'daoyuan.core': '<5.0.0' } })]),
    ])));

    expect(response.packages.map(({ id }) => id)).toEqual([alphaId]);
  });

  it('selects the highest compatible available package release with backtracking', () => {
    const response = expectResolved(resolve(request({
      packages: solve(alphaId),
    }), catalog([availablePackage(alphaId, [
      release('2.0.0', { [missingId]: '^1.0.0' }),
      release('1.0.0'),
    ])])));

    expect(response.packages).toEqual([
      expect.objectContaining({
        id: alphaId,
        version: '1.0.0',
        selection: expect.objectContaining({ kind: 'constrained' }),
      }),
    ]);
  });

  it('honors an available exact pin but does not use yanked releases for a new pin', () => {
    const packageRecord = availablePackage(alphaId, [
      release('2.0.0', undefined, { availability: 'yanked' }),
      release('1.0.0'),
    ]);
    const pinned = expectResolved(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'pin', version: '1.0.0', artifactSha256: artifactA },
      }],
    }), catalog([packageRecord])));
    expect(pinned.packages[0]).toEqual(expect.objectContaining({
      version: '1.0.0',
      selection: { kind: 'pinned' },
    }));

    const yanked = expectFailed(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'pin', version: '2.0.0', artifactSha256: artifactB },
      }],
    }), catalog([packageRecord])));
    expect(yanked.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'PINNED_RELEASE_UNAVAILABLE' }),
    ]));
  });

  it('retains an exact yanked installed release in the installation graph', () => {
    const response = expectResolved(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'retain-exact', version: '2.0.0', artifactSha256: artifactB },
      }],
    }), catalog([availablePackage(alphaId, [
      release('2.0.0', undefined, { availability: 'yanked' }),
    ])])));

    expect(response.packages).toEqual([
      expect.objectContaining({
        id: alphaId,
        version: '2.0.0',
        selection: { kind: 'retained-exact' },
      }),
    ]);
  });

  it('retains an exact release from a soft-deleted installed package', () => {
    const softDeleted: TrustedPackageV2 = {
      availability: 'unavailable',
      id: alphaId,
      type: 'mod',
      reason: 'soft_deleted',
      releases: [release('1.0.0')],
    };
    const response = expectResolved(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'retain-exact', version: '1.0.0', artifactSha256: artifactA },
      }],
    }), catalog([softDeleted])));

    expect(response.packages[0]).toEqual(expect.objectContaining({
      id: alphaId,
      selection: { kind: 'retained-exact' },
    }));
  });

  it('rejects retained bytes that do not match trusted exact artifact evidence', () => {
    const response = expectFailed(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'retain-exact', version: '1.0.0', artifactSha256: artifactC },
      }],
    }), catalog([availablePackage(alphaId, [release('1.0.0')])])));

    expect(response.issues).toEqual([
      expect.objectContaining({
        code: 'RETAINED_RELEASE_UNAVAILABLE',
        reason: 'artifact_mismatch',
      }),
    ]);
  });

  it('fails explicitly when an installed dependency requires an excluded package', () => {
    const response = expectFailed(resolve(request({
      packages: solve(alphaId),
      excludedPackageIds: [betaId],
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [betaId]: '^1.0.0' })]),
      availablePackage(betaId, [release('1.0.0')]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'PACKAGE_EXCLUDED',
        packageId: betaId,
      }),
    ]));
  });

  it('uses candidate selections only when the dependency enters the installed closure', () => {
    const response = expectResolved(resolve(request({
      packages: solve(alphaId),
      candidateSelections: [{
        id: betaId,
        selection: { kind: 'pin', version: '1.0.0', artifactSha256: artifactA },
      }],
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [betaId]: '^1.0.0' })]),
      availablePackage(betaId, [release('2.0.0'), release('1.0.0')]),
    ])));

    expect(response.packages).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: betaId, version: '1.0.0', selection: { kind: 'pinned' } }),
    ]));
  });

  it.each([
    ['a dependency cycle', { [alphaId]: '^1.0.0' }, 'DEPENDENCY_CYCLE'],
    ['an incompatible core range', { 'daoyuan.core': '^9.0.0' }, 'DEPENDENCY_RANGE_UNSATISFIED'],
  ] as const)('reports %s', (_name, dependencies, code) => {
    const response = expectFailed(resolve(request({
      packages: solve(alphaId),
    }), catalog([availablePackage(alphaId, [release('1.0.0', dependencies)])])));
    expect(response.issues).toContainEqual(expect.objectContaining({ code }));
  });

  it('reports the unsupported core version', () => {
    const unsupportedCore = expectFailed(resolve(request({ coreVersion: '5.3.0' }), catalog()));
    expect(unsupportedCore.issues).toEqual([
      expect.objectContaining({
        code: 'CORE_VERSION_UNSUPPORTED',
        coreVersion: '5.3.0',
      }),
    ]);
  });
});

describe('historical relations in resolution', () => {
  it('evaluates transitive creator conflicts against each card without leaking a cached verdict', () => {
    const creator = 'dlc:daoyuan.character_creator';
    const dependent = availablePackage(alphaId, [release('1.0.0', { [betaId]: '*' })]);
    const replacement = availablePackage(betaId, [release('1.0.0', { 'daoyuan.core': '*' },
      { conflicts: { 'daoyuan.character_creator': '*' } })]);
    const requiresOriginal = availablePackage(omegaId, [release('1.0.0', { 'daoyuan.character_creator': '*' })]);
    const prepared = prepareWorkshopCatalog(catalog([dependent, replacement, requiresOriginal], {
      coreVersions: ['5.4.0', '5.6.0', '5.7.0'],
    }));
    const resolve = (resolverRequest: ResolverRequest) => prepared.resolve(resolverRequest).response;
    // The core still owns the creator on 5.4.0; from 5.4.2 it is a removable built-in DLC.
    expect(resolve(request({ coreVersion: '5.4.0', packages: solve(alphaId) })).status).toBe('failed');
    for (const coreVersion of ['5.6.0', '5.7.0']) {
      const compatible = expectResolved(resolve(request({ coreVersion, packages: solve(alphaId) })));
      expect(compatible.packages.map(pkg => pkg.id)).toEqual([betaId, alphaId]);
    }
    expect(resolve(request({ coreVersion: '5.7.0', packages: solve(alphaId, omegaId) })).status).toBe('failed');
    expect(resolve(request({ coreVersion: '5.7.0', packages: solve(omegaId), excludedPackageIds: [creator] })).status).toBe('failed');
  });

  // The spec's worked example: two historical component dependencies.
  const historical = availablePackage(alphaId, [release('1.0.0', {
    'daoyuan.realm.xuantian': '^5.5.0',
    'daoyuan.worldbook.core.mvu': '>=5.6.0',
  })]);
  const cores = { coreVersions: ['5.5.5', '5.6.0'] } as const;

  it('admits a core that satisfies every historical component range', () => {
    const response = expectResolved(resolve(request({
      coreVersion: '5.6.0',
      packages: solve(alphaId),
    }), catalog([historical], cores)));

    expect(response.packages.map(({ id, version }) => `${id}@${version}`)).toEqual([`${alphaId}@1.0.0`]);
    expect(response.loadOrder.map(({ kind }) => kind)).toEqual(['core', 'package']);
  });

  it('excludes a core that misses one historical component range and names that constraint', () => {
    const response = expectFailed(resolve(request({
      coreVersion: '5.5.5',
      packages: solve(alphaId),
    }), catalog([historical], cores)));
    const unsatisfied = response.issues.filter(({ code }) => code === 'DEPENDENCY_RANGE_UNSATISFIED');

    expect(unsatisfied).toEqual([expect.objectContaining({
      declaration: { declaredById: alphaId, targetId: 'daoyuan.core', range: '>=5.6.0' },
      availableVersions: ['5.5.5'],
    })]);
  });

  it('keeps an explicit core dependency beside a historical one', () => {
    const response = expectFailed(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', {
        'daoyuan.core': '^6.0.0',
        'daoyuan.realm.xuantian': '^5.2.0',
      })]),
    ])));

    expect(response.issues).toContainEqual(expect.objectContaining({
      code: 'DEPENDENCY_RANGE_UNSATISFIED',
      declaration: { declaredById: alphaId, targetId: 'daoyuan.core', range: '^6.0.0' },
    }));
  });

  it('maps the legacy injection component to the core, not to the character-pool DLC', () => {
    const response = expectResolved(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [legacyInjectionId]: '^5.2.0' })]),
    ])));

    expect(response.packages.map(({ id }) => id)).toEqual([alphaId]);
  });

  it('selects the character-pool DLC release that satisfies the historical range and the fixed core', () => {
    const response = expectResolved(resolve(request({
      coreVersion: '5.5.0',
      packages: solve(alphaId),
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [workshopInjectionId]: '^5.5.0' })]),
    ], { coreVersions: ['5.5.0', '5.6.0'] })));

    expect(response.packages).toContainEqual(expect.objectContaining({
      id: poolDlcId,
      version: '5.5.0',
      builtin: true,
    }));
    expect(response.loadOrder).toEqual([
      { kind: 'core', id: 'daoyuan.core' },
      { kind: 'package', id: poolDlcId },
      { kind: 'package', id: alphaId },
    ]);
  });

  it('lets one compatible character-pool DLC release serve several dependents', () => {
    const response = expectResolved(resolve(request({
      coreVersion: '5.6.0',
      packages: solve(alphaId, omegaId),
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [workshopInjectionId]: '^5.5.0' })]),
      availablePackage(omegaId, [release('1.0.0', { [poolDlcId]: '>=5.6.0' })]),
    ], { coreVersions: ['5.5.0', '5.6.0'] })));

    expect(response.packages.filter(({ id }) => id === poolDlcId)).toEqual([
      expect.objectContaining({ version: '5.6.0' }),
    ]);
  });

  it('fails when no character-pool DLC release satisfies both the historical range and the fixed core', () => {
    const response = expectFailed(resolve(request({
      coreVersion: '5.5.0',
      packages: solve(alphaId),
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [workshopInjectionId]: '^5.5.0', [poolDlcId]: '>=5.6.0' })]),
    ], { coreVersions: ['5.5.0', '5.6.0'] })));
    const declarations = response.issues.flatMap((issue) => (
      issue.code === 'DEPENDENCY_RANGE_UNSATISFIED' ? [issue.declaration] : []
    ));

    expect(declarations).toEqual(expect.arrayContaining([
      { declaredById: alphaId, targetId: poolDlcId, range: '>=5.6.0' },
    ]));
  });

  it.each([['5.5.5', '5.5.5'], ['5.5.4', '^5.4.2']])('supplies built-in injection for %s', (coreVersion, range) => {
    const response = expectResolved(resolve(request({ coreVersion, packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', { 'daoyuan.core': coreVersion, [workshopInjectionId]: range })]),
    ], { coreVersions: [coreVersion] })));
    expect(response.packages).toContainEqual(expect.objectContaining({ id: poolDlcId, version: coreVersion, builtin: true }));
  });

});

describe('releases that conflict with a card component', () => {
  const ineligible = release('2.0.0', undefined, {
    conflicts: { 'daoyuan.unknown.immortal': '<5.4.0', 'daoyuan.unknown.xuantian': '*' },
  });

  it('skips an ineligible release in an unpinned solve and names it in the selection reason', () => {
    const response = expectResolved(resolve(request({
      coreVersion: '5.6.0',
      packages: solve(alphaId),
    }), catalog([
      availablePackage(alphaId, [ineligible, release('1.0.0', { 'daoyuan.core': '^5.2.0' })]),
    ], { coreVersions: ['5.6.0'] })));

    expect(response.packages).toEqual([expect.objectContaining({
      id: alphaId,
      version: '1.0.0',
      selection: {
        kind: 'constrained',
        rejectedHigherCandidates: [{
          version: '2.0.0',
          issues: [expect.objectContaining({
            code: 'RELEASE_INELIGIBLE',
            packageId: alphaId,
            version: '2.0.0',
            componentIds: ['daoyuan.unknown.immortal', 'daoyuan.unknown.xuantian'],
          })],
        }],
      },
    })]);
  });

  it('rejects the release even when the conflict range excludes the core version', () => {
    const response = expectFailed(resolve(request({
      coreVersion: '5.6.0',
      packages: solve(alphaId),
    }), catalog([
      availablePackage(alphaId, [release('1.0.0', { 'daoyuan.core': '^5.2.0' }, {
        conflicts: { 'daoyuan.unknown.immortal': '<5.4.0' },
      })]),
    ], { coreVersions: ['5.6.0'] })));

    expect(response.issues).toContainEqual(expect.objectContaining({
      code: 'RELEASE_INELIGIBLE',
      packageId: alphaId,
      version: '1.0.0',
      componentIds: ['daoyuan.unknown.immortal'],
    }));
    expect(response.issues.map(({ code }) => code)).not.toContain('NODE_CONFLICT');
  });

  it.each([
    ['pin', { kind: 'pin', version: '2.0.0', artifactSha256: artifactB }],
    ['retain-exact', { kind: 'retain-exact', version: '2.0.0', artifactSha256: artifactB }],
  ] as const)('fails a %s selection of an ineligible release with the release and its components', (_kind, selection) => {
    const response = expectFailed(resolve(request({
      packages: [{ id: alphaId, selection }],
    }), catalog([availablePackage(alphaId, [ineligible, release('1.0.0')])])));

    expect(response.issues).toEqual([expect.objectContaining({
      code: 'RELEASE_INELIGIBLE',
      packageId: alphaId,
      version: '2.0.0',
      componentIds: ['daoyuan.unknown.immortal', 'daoyuan.unknown.xuantian'],
    })]);
  });

  it('never selects an ineligible dependency release', () => {
    const response = expectFailed(resolve(request({ packages: solve(alphaId) }), catalog([
      availablePackage(alphaId, [release('1.0.0', { [betaId]: '^2.0.0' })]),
      availablePackage(betaId, [ineligible]),
    ])));

    expect(response.issues).toContainEqual(expect.objectContaining({
      code: 'RELEASE_INELIGIBLE',
      packageId: betaId,
      version: '2.0.0',
    }));
  });
});
