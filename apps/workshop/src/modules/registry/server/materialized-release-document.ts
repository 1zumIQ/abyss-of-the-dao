import 'server-only';

import { z } from 'zod';

import { packageVersionSchema } from '@/modules/content/domain';
import {
  MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS,
  MAX_PUBLIC_RELEASE_ASSET_ITEMS,
  REGISTRY_PREVIEW_MAX_ENTRIES,
  WorkshopRegistryError,
  publicReleaseAssetSchemaV1,
  publicReleaseEntrySchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseRelationItemSchemaV1,
  registryArtifactDownloadApiPath,
  registryArtifactDownloadPathSchemaV1,
  registryReleaseAvailabilitySchemaV1,
  registryReleaseReadmeRawApiPath,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  type RegistryAvailablePackageReleaseV1,
  type RegistryAvailablePackageV1,
  type ReleaseDocumentWireV1,
} from '@/modules/registry/domain';
import {
  compareBinaryText,
  packageIdSchemaV1,
} from '@/modules/resolution/domain';

import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';
import { createPublicReleaseReadmePreview } from './readme-preview';

export const MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS = 80;
export const MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS = 50;

export type MaterializedReleaseDocumentFetchOptions = Readonly<{
  cache: 'force-cache';
  expectedByteLength: number;
}>;

export type MaterializedReleaseDocumentByteFetcher = (
  url: string,
  options: MaterializedReleaseDocumentFetchOptions,
) => Promise<Uint8Array>;

const materializedReleaseRelationItemsSchemaV1 = z.array(
  publicReleaseRelationItemSchemaV1,
).max(MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS).superRefine((items, context) => {
  const targetIds = new Set<string>();
  items.forEach(({ targetId }, index) => {
    if (targetIds.has(targetId)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Materialized relation targets must be unique',
      });
    }
    targetIds.add(targetId);
    if (index > 0 && compareBinaryText(items[index - 1].targetId, targetId) >= 0) {
      context.addIssue({
        code: 'custom',
        path: [index, 'targetId'],
        message: 'Materialized relations must use ascending target ID order',
      });
    }
  });
});

const materializedReleaseRelationsCommonShapeV1 = {
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  dependencies: materializedReleaseRelationItemsSchemaV1,
  conflicts: materializedReleaseRelationItemsSchemaV1,
  truncated: z.boolean(),
} as const;

function addMaterializedReleaseRelationIssues(
  projection: Readonly<{
    dependencies: readonly Readonly<{ targetId: string }>[];
    conflicts: readonly Readonly<{ targetId: string }>[];
  }>,
  context: z.RefinementCtx,
): void {
  if (
    projection.dependencies.length + projection.conflicts.length
    > MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Materialized relation preview exceeds its item limit',
    });
  }
  const dependencyIds = new Set(
    projection.dependencies.map(({ targetId }) => targetId),
  );
  projection.conflicts.forEach(({ targetId }, index) => {
    if (!dependencyIds.has(targetId)) return;
    context.addIssue({
      code: 'custom',
      path: ['conflicts', index, 'targetId'],
      message: 'A materialized relation cannot be both required and conflicting',
    });
  });
}

const materializedAvailableReleaseRelationsSchemaV1 = z.strictObject({
  ...materializedReleaseRelationsCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.available),
  completeArtifactUrl: registryArtifactDownloadPathSchemaV1,
}).superRefine(addMaterializedReleaseRelationIssues);

const materializedYankedReleaseRelationsSchemaV1 = z.strictObject({
  ...materializedReleaseRelationsCommonShapeV1,
  availability: z.literal(registryReleaseAvailabilitySchemaV1.enum.yanked),
}).superRefine(addMaterializedReleaseRelationIssues);

/** A yanked projection has no field capable of becoming an install link. */
export const materializedReleaseRelationsSchemaV1 = z.union([
  materializedAvailableReleaseRelationsSchemaV1,
  materializedYankedReleaseRelationsSchemaV1,
]);

export const materializedReleaseEntriesSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  entries: z.array(publicReleaseEntrySchemaV1)
    .max(MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS)
    .superRefine((entries, context) => {
      const entryIds = new Set<string>();
      const nextOrdinal = { worldbook: 0, regex: 0 };
      let currentGroup = 0;
      entries.forEach((entry, index) => {
        if (entryIds.has(entry.entryId)) {
          context.addIssue({
            code: 'custom',
            path: [index, 'entryId'],
            message: 'Materialized entry preview IDs must be unique',
          });
        }
        entryIds.add(entry.entryId);
        const group = entry.kind === 'regex' ? 'regex' : 'worldbook';
        const groupIndex = group === 'worldbook' ? 0 : 1;
        if (groupIndex < currentGroup || entry.ordinal !== nextOrdinal[group]) {
          context.addIssue({
            code: 'custom',
            path: [index, 'ordinal'],
            message: 'Materialized entry preview order must remain contiguous',
          });
        }
        currentGroup = groupIndex;
        nextOrdinal[group] += 1;
      });
    }),
  totalCount: z.number().int().positive().max(REGISTRY_PREVIEW_MAX_ENTRIES).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  if (
    projection.entries.length > projection.totalCount
    || projection.truncated !== (projection.entries.length < projection.totalCount)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Materialized entry preview bounds must match its total count',
    });
  }
});

export const materializedReleaseAssetsSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  assets: z.array(publicReleaseAssetSchemaV1)
    .max(MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS)
    .superRefine((assets, context) => {
      assets.forEach((asset, index) => {
        if (
          index === 0
          || compareBinaryText(assets[index - 1].assetId, asset.assetId) < 0
        ) return;
        context.addIssue({
          code: 'custom',
          path: [index, 'assetId'],
          message: 'Materialized asset preview must use ascending asset ID order',
        });
      });
    }),
  totalCount: z.number().int().nonnegative().max(MAX_PUBLIC_RELEASE_ASSET_ITEMS).safe(),
  truncated: z.boolean(),
}).superRefine((projection, context) => {
  if (
    projection.assets.length > projection.totalCount
    || projection.truncated !== (projection.assets.length < projection.totalCount)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['truncated'],
      message: 'Materialized asset preview bounds must match its total count',
    });
  }
});

export const materializedReleaseDocumentProjectionSchemaV1 = z.strictObject({
  readme: publicReleaseReadmeSchemaV1,
  entries: materializedReleaseEntriesSchemaV1,
  assets: materializedReleaseAssetsSchemaV1,
  relations: materializedReleaseRelationsSchemaV1,
}).superRefine((projection, context) => {
  const identity = projection.readme;
  for (const [field, candidate] of Object.entries({
    entries: projection.entries,
    assets: projection.assets,
    relations: projection.relations,
  })) {
    if (
      candidate.packageId === identity.packageId
      && candidate.version === identity.version
    ) continue;
    context.addIssue({
      code: 'custom',
      path: [field],
      message: 'ReleaseDocument projections must share one exact release identity',
    });
  }
});

export type MaterializedReleaseRelationsV1 = z.infer<
  typeof materializedReleaseRelationsSchemaV1
>;
export type MaterializedReleaseEntriesV1 = z.infer<
  typeof materializedReleaseEntriesSchemaV1
>;
export type MaterializedReleaseAssetsV1 = z.infer<
  typeof materializedReleaseAssetsSchemaV1
>;
export type MaterializedReleaseDocumentProjectionV1 = z.infer<
  typeof materializedReleaseDocumentProjectionSchemaV1
>;

export type VerifiedMaterializedReleaseDocumentV1 = Readonly<{
  workshopPackage: RegistryAvailablePackageV1;
  release: RegistryAvailablePackageReleaseV1;
  document: ReleaseDocumentWireV1;
}>;

export class MaterializedReleaseDocumentReadError extends Error {
  readonly code = 'MATERIALIZED_RELEASE_DOCUMENT_READ_FAILED' as const;

  constructor() {
    super('Materialized ReleaseDocument is unavailable');
    this.name = 'MaterializedReleaseDocumentReadError';
  }
}

function registryNotFound(
  code: 'PACKAGE_NOT_FOUND' | 'RELEASE_NOT_FOUND',
): WorkshopRegistryError {
  return new WorkshopRegistryError(code, code.replaceAll('_', ' ').toLowerCase());
}

function requireVisiblePackage(
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
): RegistryAvailablePackageV1 {
  const packageId = packageIdSchemaV1.safeParse(rawPackageId);
  if (!packageId.success) throw registryNotFound('PACKAGE_NOT_FOUND');
  const workshopPackage = snapshot.index.packages.find((candidate) => (
    candidate.packageId === packageId.data
  ));
  if (!workshopPackage || workshopPackage.availability !== 'available') {
    throw registryNotFound('PACKAGE_NOT_FOUND');
  }
  return workshopPackage;
}

function requireRelease(
  workshopPackage: RegistryAvailablePackageV1,
  rawVersion: string,
): RegistryAvailablePackageReleaseV1 {
  const version = packageVersionSchema.safeParse(rawVersion);
  if (!version.success) throw registryNotFound('RELEASE_NOT_FOUND');
  const release = workshopPackage.releases.find((candidate) => (
    candidate.version === version.data
  ));
  if (!release) throw registryNotFound('RELEASE_NOT_FOUND');
  return release;
}

function resolveImmutableContentUrl(contentBaseUrl: string, pathname: string): string {
  const resolved = new URL(pathname, contentBaseUrl).toString();
  if (resolved !== `${contentBaseUrl}${pathname}`) {
    throw new MaterializedReleaseDocumentReadError();
  }
  return resolved;
}

function projectReleaseEntries(
  packageId: string,
  version: string,
  document: ReleaseDocumentWireV1,
) {
  const entry = (entryId: string) => {
    const selected = document.entries[entryId];
    if (!selected) throw new MaterializedReleaseDocumentReadError();
    return selected;
  };
  const worldbookEntries = document.ordering.worldbookOrder.map((entryId, ordinal) => {
    const selected = entry(entryId);
    return {
      entryId,
      kind: selected.type,
      ordinal,
      defaultEnabled: selected.defaultEnabled,
    };
  });
  const regexEntries = document.ordering.regexOrder.map((entryId, ordinal) => {
    const selected = entry(entryId);
    return {
      entryId,
      kind: selected.type,
      ordinal,
      defaultEnabled: selected.defaultEnabled,
    };
  });
  const entries = [...worldbookEntries, ...regexEntries];
  const preview = entries.slice(0, MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS);
  return materializedReleaseEntriesSchemaV1.parse({
    packageId,
    version,
    entries: preview,
    totalCount: entries.length,
    truncated: preview.length < entries.length,
  });
}

function projectReleaseAssets(
  packageId: string,
  version: string,
  contentBaseUrl: string,
  document: ReleaseDocumentWireV1,
) {
  const assets = Object.entries(document.assets)
    .sort(([left], [right]) => compareBinaryText(left, right))
    .map(([assetId, asset]) => ({
      assetId,
      label: asset.label,
      path: asset.path,
      blobId: asset.blobId,
      sha256: asset.sha256,
      mimeType: asset.mediaType,
      width: asset.width,
      height: asset.height,
      byteLength: asset.byteLength,
      url: resolveImmutableContentUrl(contentBaseUrl, asset.pathname),
    }));
  const preview = assets.slice(0, MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS);
  return materializedReleaseAssetsSchemaV1.parse({
    packageId,
    version,
    assets: preview,
    totalCount: assets.length,
    truncated: preview.length < assets.length,
  });
}

function projectReleaseRelations(
  packageId: string,
  version: string,
  availability: RegistryAvailablePackageReleaseV1['availability'],
  document: ReleaseDocumentWireV1,
): MaterializedReleaseRelationsV1 {
  const candidates = [
    ...Object.entries(document.dependencies).map(([targetId, range]) => ({
      kind: 'dependency' as const,
      targetId,
      range,
    })),
    ...Object.entries(document.conflicts).map(([targetId, range]) => ({
      kind: 'conflict' as const,
      targetId,
      range,
    })),
  ].sort((left, right) => {
    const byTargetId = compareBinaryText(left.targetId, right.targetId);
    if (byTargetId !== 0) return byTargetId;
    return left.kind === 'dependency' ? -1 : 1;
  });
  const preview = candidates.slice(0, MAX_PUBLIC_RELEASE_RELATION_PREVIEW_ITEMS);
  const common = {
    packageId,
    version,
    availability,
    dependencies: preview
      .filter(({ kind }) => kind === 'dependency')
      .map(({ targetId, range }) => ({ targetId, range })),
    conflicts: preview
      .filter(({ kind }) => kind === 'conflict')
      .map(({ targetId, range }) => ({ targetId, range })),
    truncated: candidates.length > preview.length,
  } as const;
  return materializedReleaseRelationsSchemaV1.parse(
    availability === registryReleaseAvailabilitySchemaV1.enum.available
      ? {
          ...common,
          completeArtifactUrl: registryArtifactDownloadApiPath(packageId, version),
        }
      : common,
  );
}

function projectReleaseDocument(
  snapshot: MaterializedRegistrySnapshot,
  workshopPackage: RegistryAvailablePackageV1,
  release: RegistryAvailablePackageReleaseV1,
  document: ReleaseDocumentWireV1,
): MaterializedReleaseDocumentProjectionV1 {
  const packageId = workshopPackage.packageId;
  const version = release.version;
  const assets = projectReleaseAssets(
    packageId,
    version,
    snapshot.descriptor.contentBaseUrl,
    document,
  );
  return materializedReleaseDocumentProjectionSchemaV1.parse({
    readme: {
      packageId,
      version,
      ...createPublicReleaseReadmePreview(document.readme),
      rawUrl: registryReleaseReadmeRawApiPath(packageId, version),
      allowedImageUrls: Object.entries(document.assets)
        .sort(([left], [right]) => compareBinaryText(left, right))
        .map(([, { pathname }]) => resolveImmutableContentUrl(
          snapshot.descriptor.contentBaseUrl,
          pathname,
        )),
    },
    entries: projectReleaseEntries(packageId, version, document),
    assets,
    relations: projectReleaseRelations(
      packageId,
      version,
      release.availability,
      document,
    ),
  });
}

/**
 * Resolves exactly one immutable ReleaseDocument from a previously verified
 * generation. The locator, byte identity, schema, and every duplicated release
 * fact are verified before any public projection is returned.
 */
export async function loadMaterializedReleaseDocumentProjection(
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
  rawVersion: string,
  fetchBytes: MaterializedReleaseDocumentByteFetcher,
): Promise<MaterializedReleaseDocumentProjectionV1> {
  const verified = await loadVerifiedMaterializedReleaseDocument(
    snapshot,
    rawPackageId,
    rawVersion,
    fetchBytes,
  );
  return projectReleaseDocument(
    snapshot,
    verified.workshopPackage,
    verified.release,
    verified.document,
  );
}

/**
 * Loads one exact ReleaseDocument while retaining its already cross-checked
 * Index identities for server-side compatibility projections. Callers must
 * project from this returned unit instead of performing a second current
 * pointer read.
 */
export async function loadVerifiedMaterializedReleaseDocument(
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
  rawVersion: string,
  fetchBytes: MaterializedReleaseDocumentByteFetcher,
): Promise<VerifiedMaterializedReleaseDocumentV1> {
  const workshopPackage = requireVisiblePackage(snapshot, rawPackageId);
  const release = requireRelease(workshopPackage, rawVersion);
  try {
    const documentUrl = resolveImmutableContentUrl(
      snapshot.descriptor.contentBaseUrl,
      release.releaseDocument.pathname,
    );
    const bytes = await fetchBytes(documentUrl, Object.freeze({
      cache: 'force-cache',
      expectedByteLength: release.releaseDocument.byteLength,
    }));
    const verified = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      workshopPackage,
      release.version,
      bytes,
    );
    return Object.freeze({
      workshopPackage,
      release,
      document: verified.wire,
    });
  } catch {
    throw new MaterializedReleaseDocumentReadError();
  }
}
