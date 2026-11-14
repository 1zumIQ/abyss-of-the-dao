import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  ResolverRequestSchemaVersion,
  ResolverResponseSchemaVersion,
  ResolverVersion,
  resolverIssueCodeSchemaV1,
  resolverIssueSchemaV1,
  resolverRequestCodec,
  resolverRequestDataSchemaV1,
  resolvedResponseDataSchemaV1,
  resolverResponseCodec,
  resolverResponseDataSchemaV1,
  selectableCardComponentIdSchemaV1,
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  trustedCatalogSnapshotEnvelopeSchemaV1,
  type ResolverRequestDataV1,
  type ResolvedResponseDataV1,
  type ResolverResponseDataV1,
  type TrustedCatalogSnapshotDataV2,
} from './contracts';
import { cardComponentIdSchema } from '@daoyuan/domain/card-manifest';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow` as const;
const packageEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const artifactSha256 = 'b'.repeat(64);
const cardManifestHash = `sha256:${'c'.repeat(64)}` as const;
const blobId = `sha256:${'d'.repeat(64)}` as const;
const legacyComponentId = 'daoyuan.character-injection.legacy' as const;
const workshopComponentId = 'daoyuan.character-injection.workshop' as const;

function createRequest(): ResolverRequestDataV1 {
  return {
    coreVersion: '5.2.0',
    retainedComponentIds: ['daoyuan.worldbook.core'],
    replaceableComponentPreferences: [{
      preferredComponentId: legacyComponentId,
      candidateComponentIds: [legacyComponentId, workshopComponentId],
    }],
    packages: [{
      id: packageId,
      selection: {
        kind: 'retain-exact',
        version: '1.0.0',
        artifactSha256,
      },
    }],
    candidateSelections: [],
    excludedPackageIds: [],
  };
}

function createCatalog(): TrustedCatalogSnapshotDataV2 {
  return {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.worldbook.core',
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }, {
        id: legacyComponentId,
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: { [workshopComponentId]: '^5.2.0' },
        entries: [],
      }, {
        id: workshopComponentId,
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: { [legacyComponentId]: '^5.2.0' },
        entries: [],
      }],
    }],
    packages: [{
      availability: 'available',
      id: packageId,
      type: 'mod',
      releases: [{
        contentVersion: 1,
        availability: 'available',
        version: '1.0.0',
        artifactSha256,
        blobIds: [blobId],
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [{
          entryId: packageEntryId,
          kind: 'worldbook',
          defaultEnabled: false,
        }],
      }],
    }],
  };
}

function createResolvedResponse(): ResolvedResponseDataV1 {
  return {
    status: 'resolved',
    resolverVersion: ResolverVersion,
    core: {
      id: 'daoyuan.core',
      version: '5.2.0',
      cardManifestHash,
    },
    components: [{
      id: 'daoyuan.core',
      required: true,
      effectiveVersion: '5.2.0',
    }, {
      id: 'daoyuan.worldbook.core',
      required: false,
      effectiveVersion: '5.2.0',
    }],
    packages: [{
      id: packageId,
      type: 'mod',
      version: '1.0.0',
      artifactSha256,
      blobIds: [blobId],
      selection: { kind: 'retained-exact' },
    }],
    loadOrder: [
      { kind: 'component', id: 'daoyuan.core' },
      { kind: 'component', id: 'daoyuan.worldbook.core' },
      { kind: 'package', id: packageId },
    ],
  };
}

describe('resolver request contract', () => {
  it('keeps the core implicit while accepting extensible component IDs', () => {
    expect(cardComponentIdSchema.safeParse('daoyuan.future.component').success).toBe(true);
    expect(selectableCardComponentIdSchemaV1.safeParse('daoyuan.future.component').success)
      .toBe(true);
    expect(selectableCardComponentIdSchemaV1.safeParse('daoyuan.core').success).toBe(false);
  });

  it('round-trips only the current installation envelope', () => {
    const request = createRequest();
    expect(resolverRequestCodec.decodeJson(resolverRequestCodec.encodeJson(request))).toEqual({
      schemaVersion: ResolverRequestSchemaVersion,
      data: request,
    });
    expect(resolverRequestCodec.safeDecode({ schemaVersion: 2, data: request }).success).toBe(false);
    expect(resolverRequestCodec.safeDecode({
      schemaVersion: 99,
      data: request,
    }).success).toBe(false);
  });

  it('accepts only a canonical core version', () => {
    const request = createRequest();
    expect(resolverRequestDataSchemaV1.safeParse(request).success).toBe(true);
    for (const coreVersion of ['5.2', 'v5.2.0', '05.2.0', '5.2.0-beta.1']) {
      expect(resolverRequestDataSchemaV1.safeParse({
        ...request,
        coreVersion,
      }).success).toBe(false);
    }
  });

  it('requires installation inputs and strips activation-only additions', () => {
    expect(resolverRequestDataSchemaV1.safeParse({
      coreVersion: '5.2.0',
      enabledComponentIds: ['daoyuan.worldbook.core'],
      disabledComponentIds: [],
      packages: [],
      candidateSelections: [],
      disabledPackages: [],
      entryPolicies: [],
    }).success).toBe(false);
    const request = createRequest();
    expect(resolverRequestCodec.decode({
      schemaVersion: ResolverRequestSchemaVersion,
      data: {
        ...request,
        enabledComponentIds: ['daoyuan.worldbook.core'],
        disabledComponentIds: [],
        disabledPackages: [packageId],
        entryPolicies: [{ entryId: packageEntryId, enabled: false }],
      },
    }).data).toEqual(request);
  });

  it('keeps hard roots, replaceable preferences and exclusions disjoint', () => {
    const request = createRequest();
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      retainedComponentIds: [legacyComponentId],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      candidateSelections: [{ id: packageId, selection: { kind: 'solve' } }],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      excludedPackageIds: [packageId],
    }).success).toBe(false);
  });

  it('limits retain-exact to installed package roots', () => {
    const request = createRequest();
    expect(resolverRequestDataSchemaV1.safeParse(request).success).toBe(true);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      packages: [],
      candidateSelections: [{
        id: packageId,
        selection: { kind: 'retain-exact', version: '1.0.0', artifactSha256 },
      }],
    }).success).toBe(false);
  });
});

/** Frozen bytes of the shipped v1 trusted catalog writer. */
const frozenTrustedCatalogV1 = `{"schemaVersion":1,"data":{"cardManifests":[{"coreVersion":"5.2.0","cardManifestHash":"sha256:${'c'.repeat(64)}","components":[{"id":"daoyuan.core","required":true,"dependencies":{},"conflicts":{},"entries":[]}]}],"packages":[{"availability":"available","id":"mod:pub_v1_${'a'.repeat(32)}.snow","type":"mod","releases":[{"availability":"yanked","version":"1.0.0","artifactSha256":"${'b'.repeat(64)}","blobIds":[],"dependencies":{"daoyuan.core":"^5.2.0"},"conflicts":{},"entries":[{"entryId":"entry_01890d57-02d8-7cc1-98a1-123456789abc","kind":"regex","defaultEnabled":true}]}]}]}}`;

describe('trusted catalog contract', () => {
  it('decodes frozen v1 catalog bytes as entry-content 1 releases', () => {
    const decoded = decodeFrozenBytes(trustedCatalogSnapshotCodec, frozenTrustedCatalogV1);
    expect(decoded.schemaVersion).toBe(2);
    const { data } = JSON.parse(frozenTrustedCatalogV1) as { data: TrustedCatalogSnapshotDataV2 };
    expect(decoded.data).toEqual({
      ...data,
      packages: data.packages.map((pkg) => ({
        ...pkg,
        releases: pkg.releases.map((release) => ({ ...release, contentVersion: 1 })),
      })),
    });

    const scriptInV1 = frozenTrustedCatalogV1.replace('"kind":"regex"', '"kind":"script"');
    expect(trustedCatalogSnapshotCodec.safeDecode(JSON.parse(scriptInV1)).success).toBe(false);
  });

  it('writes v2 catalogs whose release tags admit their entry kinds', () => {
    const catalog = createCatalog();
    const release = catalog.packages[0]?.releases[0];
    if (!release) throw new Error('Expected release fixture');
    release.entries.push({ entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abd', kind: 'script', defaultEnabled: true });
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse(catalog).success).toBe(false);
    release.contentVersion = 2;
    expect(trustedCatalogSnapshotCodec.encode(catalog)).toEqual({ schemaVersion: 2, data: catalog });
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: catalog.packages.map((pkg) => ({
        ...pkg,
        releases: pkg.releases.map((item) => ({ ...item, contentVersion: 3 })),
      })),
    }).success).toBe(false);
    expect(trustedCatalogSnapshotCodec.decodeJson(
      trustedCatalogSnapshotCodec.encodeJson(catalog),
    )).toEqual({ schemaVersion: 2, data: catalog });
  });

  it('round-trips the frozen catalog and preserves yanked release evidence', () => {
    const catalog = createCatalog();
    expect(trustedCatalogSnapshotCodec.decodeJson(
      trustedCatalogSnapshotCodec.encodeJson(catalog),
    )).toEqual({ schemaVersion: 2, data: catalog });
    expect(trustedCatalogSnapshotCodec.safeDecode({
      schemaVersion: 3,
      data: catalog,
    }).success).toBe(false);
    expect(trustedCatalogSnapshotCodec.safeDecode({
      schemaVersion: 99,
      data: catalog,
    }).success).toBe(false);

    const currentPackage = catalog.packages[0];
    if (!currentPackage) throw new Error('Expected package fixture');
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        ...currentPackage,
        releases: currentPackage.releases.map((release) => ({
          ...release,
          availability: 'yanked' as const,
        })),
      }],
    }).success).toBe(true);
  });

  it('requires soft-deleted packages to retain immutable releases', () => {
    const catalog = createCatalog();
    const currentPackage = catalog.packages[0];
    if (!currentPackage) throw new Error('Expected package fixture');
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        availability: 'unavailable',
        id: packageId,
        type: 'mod',
        reason: 'soft_deleted',
        releases: [],
      }],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        availability: 'unavailable',
        id: packageId,
        type: 'mod',
        reason: 'soft_deleted',
        releases: currentPackage.releases,
      }],
    }).success).toBe(true);
  });
});

describe('resolver response contract', () => {
  it('round-trips only selected installed owners with no activation projection', () => {
    const response = createResolvedResponse();
    expect(resolverResponseCodec.decodeJson(
      resolverResponseCodec.encodeJson(response),
    )).toEqual({ schemaVersion: ResolverResponseSchemaVersion, data: response });
    expect(resolverResponseCodec.decode({
      schemaVersion: ResolverResponseSchemaVersion,
      data: {
        ...response,
        components: response.components.map((component) => ({ ...component, enabled: false })),
        disabledPackages: [packageId],
        entryStates: [{ entryId: packageEntryId, enabled: false }],
      },
    }).data).toEqual(response);
  });

  it('rejects old or unknown envelopes and malformed selected closure projections', () => {
    const response = createResolvedResponse();
    expect(resolverResponseCodec.safeDecode({ schemaVersion: 2, data: response }).success)
      .toBe(false);
    expect(resolverResponseCodec.safeDecode({ schemaVersion: 99, data: response }).success)
      .toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: response.components.slice(1),
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: response.components.map((component) => (
        component.id === 'daoyuan.core'
          ? component
          : { ...component, effectiveVersion: '5.3.0' }
      )),
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      loadOrder: response.loadOrder.slice(0, -1),
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      loadOrder: [...response.loadOrder, { kind: 'component', id: legacyComponentId }],
    }).success).toBe(false);
  });

  it('accepts structured installation failures and exposes their stable codes', () => {
    const failed: ResolverResponseDataV1 = {
      status: 'failed',
      resolverVersion: ResolverVersion,
      issues: [{
        code: 'PACKAGE_EXCLUDED',
        message: 'The dependency target is excluded',
        decisionTrail: [],
        dependencyPath: [],
        packageId,
        declaration: {
          declaredById: 'daoyuan.core',
          targetId: packageId,
          range: '^1.0.0',
        },
      }],
    };
    expect(resolverResponseDataSchemaV1.safeParse(failed).success).toBe(true);
    expect(resolverIssueSchemaV1.safeParse(failed.issues[0]).success).toBe(true);
    expect(resolverIssueCodeSchemaV1.options).toEqual([
      'CORE_VERSION_UNSUPPORTED',
      'REQUESTED_PACKAGE_UNAVAILABLE',
      'PINNED_RELEASE_UNAVAILABLE',
      'RETAINED_RELEASE_UNAVAILABLE',
      'PACKAGE_EXCLUDED',
      'REPLACEABLE_COMPONENT_GROUP_INVALID',
      'DEPENDENCY_TARGET_UNAVAILABLE',
      'DEPENDENCY_RANGE_UNSATISFIED',
      'NO_COMPATIBLE_RELEASE',
      'NODE_CONFLICT',
      'DEPENDENCY_CYCLE',
      'CORE_UNREACHABLE',
    ]);
  });
});

describe('source-backed script entry-content version', () => {
  it('uses catalog v2 and EC 2 for original scripts without admitting them as EC 1', () => {
    const catalog = createCatalog();
    const manifest = catalog.cardManifests[0]!;
    manifest.contentVersion = 2;
    manifest.components[0]!.entries.push({ entryId: 'daoyuan.script.wiki', kind: 'script', defaultEnabled: true });
    const encoded = trustedCatalogSnapshotCodec.encode(catalog);
    expect(encoded.schemaVersion).toBe(2);
    expect(trustedCatalogSnapshotCodec.decode(encoded).data).toEqual(catalog);
    expect(trustedCatalogSnapshotEnvelopeSchemaV1.safeParse({ schemaVersion: 1, data: { ...catalog, packages: [] } }).success).toBe(false);
    delete manifest.contentVersion;
    expect(trustedCatalogSnapshotCodec.safeDecode({ schemaVersion: 2, data: catalog }).success).toBe(false);
  });
});
