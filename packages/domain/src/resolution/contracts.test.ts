import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  ResolverVersion,
  resolverIssueSchema,
  resolverRequestDataSchema,
  resolvedResponseDataSchema,
  resolverResponseDataSchema,
  trustedCardOwnerEntries,
  trustedCardManifestOfCore,
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  trustedCatalogSnapshotEnvelopeSchemaV1,
  type ResolverRequest,
  type ResolvedResponse,
  type ResolverResponse,
  type TrustedCatalogSnapshotDataV2,
} from './contracts';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow` as const;
const packageEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const artifactSha256 = 'b'.repeat(64);
const cardManifestHash = `sha256:${'c'.repeat(64)}` as const;
const blobId = `sha256:${'d'.repeat(64)}` as const;

function createRequest(): ResolverRequest {
  return {
    coreVersion: '5.2.0',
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

function createResolvedResponse(): ResolvedResponse {
  return {
    status: 'resolved',
    resolverVersion: ResolverVersion,
    core: {
      id: 'daoyuan.core',
      version: '5.2.0',
      cardManifestHash,
    },
    packages: [{
      id: packageId,
      type: 'mod',
      version: '1.0.0',
      artifactSha256,
      blobIds: [blobId],
      selection: { kind: 'retained-exact' },
    }],
    loadOrder: [
      { kind: 'core', id: 'daoyuan.core' },
      { kind: 'package', id: packageId },
    ],
  };
}

describe('resolver request contract', () => {
  it('reads the bare in-process request, without an Envelope', () => {
    const request = createRequest();

    expect(resolverRequestDataSchema.parse(request)).toEqual(request);
    expect(resolverRequestDataSchema.safeParse({ schemaVersion: 1, data: request }).success).toBe(false);
  });

  it('accepts only a canonical core version', () => {
    const request = createRequest();
    for (const coreVersion of ['5.2', 'v5.2.0', '05.2.0', '5.2.0-beta.1']) {
      expect(resolverRequestDataSchema.safeParse({
        ...request,
        coreVersion,
      }).success).toBe(false);
    }
  });

  it('carries no card choice: component roots, preferences and activation are dropped', () => {
    const request = createRequest();
    expect(resolverRequestDataSchema.parse({
      ...request,
      retainedComponentIds: ['daoyuan.worldbook.core'],
      replaceableComponentPreferences: [{
        preferredComponentId: 'daoyuan.regex.legacy_character_injection',
        candidateComponentIds: [
          'daoyuan.regex.legacy_character_injection',
          'daoyuan.regex.workshop_character_injection',
        ],
      }],
      enabledComponentIds: ['daoyuan.worldbook.core'],
      disabledPackages: [packageId],
      entryPolicies: [{ entryId: packageEntryId, enabled: false }],
    })).toEqual(request);
  });

  it('keeps roots, candidate selections and exclusions disjoint', () => {
    const request = createRequest();
    expect(resolverRequestDataSchema.safeParse({
      ...request,
      candidateSelections: [{ id: packageId, selection: { kind: 'solve' } }],
    }).success).toBe(false);
    expect(resolverRequestDataSchema.safeParse({
      ...request,
      excludedPackageIds: [packageId],
    }).success).toBe(false);
  });

  it('limits retain-exact to installed package roots', () => {
    const request = createRequest();
    expect(resolverRequestDataSchema.safeParse({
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
        releases: pkg.releases.map((item) => ({ ...item, contentVersion: 4 })),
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
  it('reads the bare in-process response and drops activation projections', () => {
    const response = createResolvedResponse();
    expect(resolverResponseDataSchema.parse(response)).toEqual(response);
    expect(resolverResponseDataSchema.parse({
      ...response,
      components: [{ id: 'daoyuan.core', required: true, effectiveVersion: '5.2.0' }],
      disabledPackages: [packageId],
      entryStates: [{ entryId: packageEntryId, enabled: false }],
    })).toEqual(response);
    expect(resolverResponseDataSchema.safeParse({ schemaVersion: 1, data: response }).success).toBe(false);
  });

  it('rejects a response computed with the component resolver', () => {
    expect(resolverResponseDataSchema.safeParse({
      ...createResolvedResponse(),
      resolverVersion: 1,
    }).success).toBe(false);
  });

  const selected = createResolvedResponse();
  it.each([
    ['the core missing from the load order', { loadOrder: selected.loadOrder.slice(1) }],
    ['a selected package missing from the load order', { loadOrder: selected.loadOrder.slice(0, -1) }],
    ['an unselected package in the load order', {
      loadOrder: [...selected.loadOrder, { kind: 'package', id: `mod:${publisherId}.other` }],
    }],
    ['a card component in the load order', {
      loadOrder: [...selected.loadOrder, { kind: 'component', id: 'daoyuan.worldbook.core' }],
    }],
    ['a repeated load-order node', { loadOrder: [...selected.loadOrder, selected.loadOrder[1]] }],
  ] as const)('rejects a selected closure with %s', (_name, invalid) => {
    expect(resolvedResponseDataSchema.safeParse({ ...selected, ...invalid }).success).toBe(false);
  });

  it('names the release and its card components when a release is ineligible', () => {
    const issue = {
      code: 'RELEASE_INELIGIBLE',
      message: 'The release conflicts with a card component',
      decisionTrail: [],
      dependencyPath: [],
      packageId,
      version: '1.0.0',
      componentIds: ['daoyuan.realm.immortal'],
    } as const;

    expect(resolverIssueSchema.safeParse(issue).success).toBe(true);
    expect(resolverIssueSchema.safeParse({ ...issue, componentIds: [] }).success).toBe(false);
    expect(resolverIssueSchema.safeParse({ ...issue, componentIds: [packageId] }).success).toBe(false);
  });

  it('accepts structured installation failures and exposes their stable codes', () => {
    const failed: ResolverResponse = {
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
    expect(resolverResponseDataSchema.safeParse(failed).success).toBe(true);
    // Resolver issues are persisted in validation results; their codes are a stored vocabulary.
    expect(resolverIssueSchema.options.map(({ shape }) => shape.code.value).sort()).toEqual([
      'CORE_UNREACHABLE',
      'CORE_VERSION_UNSUPPORTED',
      'DEPENDENCY_CYCLE',
      'DEPENDENCY_RANGE_UNSATISFIED',
      'DEPENDENCY_TARGET_UNAVAILABLE',
      'NODE_CONFLICT',
      'NO_COMPATIBLE_RELEASE',
      'PACKAGE_EXCLUDED',
      'PINNED_RELEASE_UNAVAILABLE',
      'RELEASE_INELIGIBLE',
      'REQUESTED_PACKAGE_UNAVAILABLE',
      'RETAINED_RELEASE_UNAVAILABLE',
    ]);
  });
});

describe('trusted catalog release entries with operations', () => {
  const addition = { entryId: packageEntryId, kind: 'worldbook', operation: 'add', defaultEnabled: true } as const;
  const replacement = {
    entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abd',
    kind: 'regex',
    operation: 'replace',
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.玄天界低阶随机npc注入' },
  } as const;

  function catalogWithRelease(contentVersion: number, entries: readonly unknown[]): unknown {
    const catalog = createCatalog();
    return {
      ...catalog,
      packages: catalog.packages.map((pkg) => ({
        ...pkg,
        releases: pkg.releases.map((release) => ({ ...release, contentVersion, entries })),
      })),
    };
  }

  it('reads additions and replacements tagged entry-content 4', () => {
    const catalog = catalogWithRelease(4, [addition, replacement]);

    const decoded = trustedCatalogSnapshotCodec.decodeJson(JSON.stringify({ schemaVersion: 2, data: catalog }));

    expect(decoded.data.packages[0]?.releases[0]?.entries).toEqual([addition, replacement]);
  });

  it('reads a release of replacements alone', () => {
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse(catalogWithRelease(4, [replacement])).success).toBe(true);
  });

  it.each([
    ['a replacement tagged entry-content 3', 3, [replacement]],
    ['an addition without an operation tagged entry-content 4', 4, [{ entryId: packageEntryId, kind: 'worldbook', defaultEnabled: true }]],
    ['a replacement without a target', 4, [{ ...replacement, target: undefined }]],
  ] as const)('rejects %s', (_name, contentVersion, entries) => {
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse(catalogWithRelease(contentVersion, entries)).success).toBe(false);
  });
});

describe('single-core card projection of the trusted catalog', () => {
  const entries = [
    { entryId: 'daoyuan.worldbook.境界', kind: 'worldbook', defaultEnabled: true },
    { entryId: 'daoyuan.regex.玄天界低阶随机npc注入', kind: 'regex', defaultEnabled: false },
  ] as const;

  it('projects the card as one required core that owns every entry and relates to nothing', () => {
    expect(trustedCardManifestOfCore({ coreVersion: '5.6.0', cardManifestHash, entries })).toEqual({
      coreVersion: '5.6.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries,
      }],
    });
  });

  it('keeps the frozen catalog shape, so the projection reads as catalog v2', () => {
    const manifest = trustedCardManifestOfCore({ coreVersion: '5.6.0', cardManifestHash, contentVersion: 2, entries });

    expect(trustedCatalogSnapshotDataSchemaV2.parse({ cardManifests: [manifest], packages: [] }))
      .toEqual({ cardManifests: [manifest], packages: [] });
  });

  it('rejects an entry listed twice', () => {
    expect(() => trustedCardManifestOfCore({
      coreVersion: '5.6.0',
      cardManifestHash,
      entries: [entries[0], entries[0]],
    })).toThrow();
  });

  it('reads every entry of a catalog frozen with components as an entry of the core', () => {
    const manifest = createCatalog().cardManifests[0]!;
    manifest.components[0]!.entries.push(entries[0]);
    manifest.components[1]!.entries.push(entries[1]);

    expect(trustedCardOwnerEntries(manifest, 'daoyuan.core')).toEqual(entries);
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
