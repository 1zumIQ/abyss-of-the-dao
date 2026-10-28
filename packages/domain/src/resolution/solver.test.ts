import { describe, expect, it } from 'vitest';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';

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

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const alphaId = `mod:${publisherId}.alpha` as const;
const betaId = 'dlc:daoyuan.beta' as const;
const missingId = `mod:${publisherId}.missing` as const;
const legacyComponentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
const workshopComponentId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const artifactA = 'a'.repeat(64);
const artifactB = 'b'.repeat(64);
const artifactC = 'c'.repeat(64);

function component(
  id: TrustedCardManifestV1['components'][number]['id'],
  options: Partial<Omit<TrustedCardManifestV1['components'][number], 'id'>> = {},
): TrustedCardManifestV1['components'][number] {
  return {
    id,
    required: false,
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: [],
    ...options,
  };
}

function injectionComponents(): TrustedCardManifestV1['components'] {
  return [
    component(legacyComponentId, {
      conflicts: { [workshopComponentId]: '^5.2.0' },
      entries: [{
        entryId: 'daoyuan.regex.legacy_injection',
        kind: 'regex',
        defaultEnabled: false,
      }],
    }),
    component(workshopComponentId, {
      conflicts: { [legacyComponentId]: '^5.2.0' },
      entries: [{
        entryId: 'daoyuan.regex.workshop_injection',
        kind: 'regex',
        defaultEnabled: false,
      }],
    }),
  ];
}

function manifest(
  components: TrustedCardManifestV1['components'] = [],
): TrustedCardManifestV1 {
  return {
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${'f'.repeat(64)}`,
    components: [{
      id: 'daoyuan.core',
      required: true,
      dependencies: {},
      conflicts: {},
      entries: [],
    }, ...components],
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

function availablePackage(
  id: typeof alphaId | typeof betaId,
  releases: TrustedPackageReleaseV2[],
): TrustedPackageV2 {
  return {
    availability: 'available',
    id,
    type: id.startsWith('dlc:') ? 'dlc' : 'mod',
    releases,
  };
}

function catalog(
  components: TrustedCardManifestV1['components'] = [],
  packages: TrustedPackageV2[] = [],
): TrustedCatalogSnapshotDataV2 {
  return { cardManifests: [manifest(components)], packages };
}

function request(
  overrides: Partial<ResolverRequestDataV1> = {},
): ResolverRequestDataV1 {
  return {
    coreVersion: '5.2.0',
    retainedComponentIds: [],
    replaceableComponentPreferences: [],
    packages: [],
    candidateSelections: [],
    excludedPackageIds: [],
    ...overrides,
  };
}

function resolve(
  resolverRequest: ResolverRequestDataV1,
  trustedCatalog: TrustedCatalogSnapshotDataV2,
): ResolverResponseDataV1 {
  return resolverResponseDataSchemaV1.parse(
    resolveWorkshopConfiguration(resolverRequest, trustedCatalog),
  );
}

function expectResolved(response: ResolverResponseDataV1) {
  expect(response.status).toBe('resolved');
  if (response.status !== 'resolved') throw new Error('Expected resolved response');
  return response;
}

function expectFailed(response: ResolverResponseDataV1) {
  expect(response.status).toBe('failed');
  if (response.status !== 'failed') throw new Error('Expected failed response');
  return response;
}

describe('Workshop installation resolver', () => {
  it('selects only the required core for an empty installation request', () => {
    const response = expectResolved(resolve(request(), catalog()));

    expect(response.components).toEqual([{
      id: 'daoyuan.core',
      required: true,
      effectiveVersion: '5.2.0',
    }]);
    expect(response.packages).toEqual([]);
    expect(response.loadOrder).toEqual([{ kind: 'component', id: 'daoyuan.core' }]);
  });

  it('keeps all-off components installed and satisfying dependencies', () => {
    const runtimeOff = component('daoyuan.logic_review', {
      entries: [{
        entryId: 'daoyuan.regex.不输出思考',
        kind: 'regex',
        defaultEnabled: false,
      }],
    });
    const response = expectResolved(resolve(request({
      retainedComponentIds: [runtimeOff.id],
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog([runtimeOff], [
      availablePackage(alphaId, [release('1.0.0', { [runtimeOff.id]: '^5.2.0' })]),
    ])));

    expect(response.components.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      runtimeOff.id,
    ]);
    expect(response.packages.map(({ id }) => id)).toEqual([alphaId]);
    expect(response).not.toHaveProperty('entryStates');
  });

  it('enforces conflicts between installed components independent of entry defaults', () => {
    const response = expectFailed(resolve(request({
      retainedComponentIds: [legacyComponentId, workshopComponentId],
    }), catalog(injectionComponents())));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'NODE_CONFLICT' }),
    ]));
  });

  it('retains the preferred replaceable implementation when unconstrained', () => {
    const response = expectResolved(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
    }), catalog(injectionComponents())));

    expect(response.components.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      legacyComponentId,
    ]);
  });

  it('lets an installation dependency replace a soft implementation preference', () => {
    const response = expectResolved(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog(injectionComponents(), [
      availablePackage(alphaId, [release('1.0.0', { [workshopComponentId]: '^5.2.0' })]),
    ])));

    expect(response.components.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      workshopComponentId,
    ]);
    expect(response.components.some(({ id }) => id === legacyComponentId)).toBe(false);
  });

  it('tries another implementation when the preferred component conflicts', () => {
    const response = expectResolved(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog(injectionComponents(), [
      availablePackage(alphaId, [release('1.0.0', undefined, {
        conflicts: { [legacyComponentId]: '^5.2.0' },
      })]),
    ])));

    expect(response.components.map(({ id }) => id)).toEqual([
      'daoyuan.core',
      workshopComponentId,
    ]);
    expect(response.packages.map(({ id }) => id)).toEqual([alphaId]);
  });

  it('fails when every replaceable implementation conflicts', () => {
    const response = expectFailed(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog(injectionComponents(), [
      availablePackage(alphaId, [release('1.0.0', undefined, {
        conflicts: { [legacyComponentId]: '^5.2.0', [workshopComponentId]: '^5.2.0' },
      })]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'NODE_CONFLICT' }),
    ]));
  });

  it('fails when independent dependencies require both exclusive implementations', () => {
    const response = expectFailed(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
      packages: [
        { id: alphaId, selection: { kind: 'solve' } },
        { id: betaId, selection: { kind: 'solve' } },
      ],
    }), catalog(injectionComponents(), [
      availablePackage(alphaId, [release('1.0.0', { [legacyComponentId]: '^5.2.0' })]),
      availablePackage(betaId, [release('1.0.0', { [workshopComponentId]: '^5.2.0' })]),
    ])));

    expect(response.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'NODE_CONFLICT' }),
    ]));
  });

  it('rejects a declared replaceable group that is not mutually exclusive in the manifest', () => {
    const response = expectFailed(resolve(request({
      replaceableComponentPreferences: [{
        preferredComponentId: legacyComponentId,
        candidateComponentIds: [legacyComponentId, workshopComponentId],
      }],
    }), catalog([
      component(legacyComponentId),
      component(workshopComponentId),
    ])));

    expect(response.issues).toEqual([
      expect.objectContaining({ code: 'REPLACEABLE_COMPONENT_GROUP_INVALID' }),
    ]);
  });

  it('selects the highest compatible available package release with backtracking', () => {
    const response = expectResolved(resolve(request({
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog([], [availablePackage(alphaId, [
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
    }), catalog([], [packageRecord])));
    expect(pinned.packages[0]).toEqual(expect.objectContaining({
      version: '1.0.0',
      selection: { kind: 'pinned' },
    }));

    const yanked = expectFailed(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'pin', version: '2.0.0', artifactSha256: artifactB },
      }],
    }), catalog([], [packageRecord])));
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
    }), catalog([], [availablePackage(alphaId, [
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
    const retainedRelease = release('1.0.0');
    const softDeleted: TrustedPackageV2 = {
      availability: 'unavailable',
      id: alphaId,
      type: 'mod',
      reason: 'soft_deleted',
      releases: [retainedRelease],
    };
    const response = expectResolved(resolve(request({
      packages: [{
        id: alphaId,
        selection: { kind: 'retain-exact', version: '1.0.0', artifactSha256: artifactA },
      }],
    }), catalog([], [softDeleted])));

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
    }), catalog([], [availablePackage(alphaId, [release('1.0.0')])])));

    expect(response.issues).toEqual([
      expect.objectContaining({
        code: 'RETAINED_RELEASE_UNAVAILABLE',
        reason: 'artifact_mismatch',
      }),
    ]);
  });

  it('fails explicitly when an installed dependency requires an excluded package', () => {
    const response = expectFailed(resolve(request({
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
      excludedPackageIds: [betaId],
    }), catalog([], [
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
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
      candidateSelections: [{
        id: betaId,
        selection: { kind: 'pin', version: '1.0.0', artifactSha256: artifactA },
      }],
    }), catalog([], [
      availablePackage(alphaId, [release('1.0.0', { [betaId]: '^1.0.0' })]),
      availablePackage(betaId, [release('2.0.0'), release('1.0.0')]),
    ])));

    expect(response.packages).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: betaId, version: '1.0.0', selection: { kind: 'pinned' } }),
    ]));
  });

  it('reports cycles, incompatible core ranges and unsupported core versions', () => {
    const cyclic = expectFailed(resolve(request({
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog([], [availablePackage(alphaId, [
      release('1.0.0', { [alphaId]: '^1.0.0' }),
    ])])));
    expect(cyclic.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'DEPENDENCY_CYCLE' }),
    ]));

    const incompatible = expectFailed(resolve(request({
      packages: [{ id: alphaId, selection: { kind: 'solve' } }],
    }), catalog([], [availablePackage(alphaId, [
      release('1.0.0', { 'daoyuan.core': '^9.0.0' }),
    ])])));
    expect(incompatible.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'DEPENDENCY_RANGE_UNSATISFIED' }),
    ]));

    const unsupportedCore = expectFailed(resolve(request({ coreVersion: '5.3.0' }), catalog()));
    expect(unsupportedCore.issues).toEqual([
      expect.objectContaining({
        code: 'CORE_VERSION_UNSUPPORTED',
        coreVersion: '5.3.0',
      }),
    ]);
  });
});
