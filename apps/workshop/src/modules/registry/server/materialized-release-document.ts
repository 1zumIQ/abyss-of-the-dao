import 'server-only';

import {
  packageIdSchemaV1,
  packageVersionSchema,
} from '@/modules/content/domain/manifest';
import {
  WorkshopRegistryError,
} from '@/modules/registry/domain/errors';
import type {
  ReleaseDocument,
} from '@/modules/registry/domain/release-document';
import {
  registryContentBaseUrlSchema,
} from '@/modules/registry/domain/snapshot-common';
import type {
  RegistryAvailablePackageReleaseV1,
  RegistryAvailablePackageV1,
} from '@/modules/registry/domain/snapshot-index';
import {
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
} from '@/modules/registry/domain/snapshot-verification';
import {
  MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS,
  MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS,
  materializedReleaseAssetsSchemaV1,
  materializedReleaseDocumentProjectionSchemaV1,
  materializedReleaseEntriesSchemaV1,
  materializedReleaseRelationsSchemaV1,
  projectMaterializedReleaseDocument,
  type MaterializedReleaseAssetsV1,
  type MaterializedReleaseDocumentProjectionV1,
  type MaterializedReleaseEntriesV1,
  type MaterializedReleaseRelationsV1,
} from '@/modules/registry/domain/release-document-presentation';
import type { MaterializedRegistrySnapshot } from './materialized-registry-reader';

export {
  MATERIALIZED_RELEASE_ASSET_PREVIEW_ITEMS,
  MATERIALIZED_RELEASE_ENTRY_PREVIEW_ITEMS,
  materializedReleaseAssetsSchemaV1,
  materializedReleaseDocumentProjectionSchemaV1,
  materializedReleaseEntriesSchemaV1,
  materializedReleaseRelationsSchemaV1,
};
export type {
  MaterializedReleaseAssetsV1,
  MaterializedReleaseDocumentProjectionV1,
  MaterializedReleaseEntriesV1,
  MaterializedReleaseRelationsV1,
};

export type MaterializedReleaseDocumentFetchOptions = Readonly<{
  cache: 'force-cache';
  expectedByteLength: number;
}>;

export type MaterializedReleaseDocumentByteFetcher = (
  url: string,
  options: MaterializedReleaseDocumentFetchOptions,
) => Promise<Uint8Array>;

export type VerifiedMaterializedReleaseDocumentV1 = Readonly<{
  workshopPackage: RegistryAvailablePackageV1;
  release: RegistryAvailablePackageReleaseV1;
  document: ReleaseDocument;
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
  const baseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const resolved = new URL(pathname, baseUrl).toString();
  if (resolved !== `${baseUrl}${pathname}`) {
    throw new MaterializedReleaseDocumentReadError();
  }
  return resolved;
}

/** Resolves and presents one immutable ReleaseDocument from one fixed snapshot. */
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
  try {
    return projectMaterializedReleaseDocument(
      snapshot.descriptor.contentBaseUrl,
      verified.workshopPackage,
      verified.release.version,
      verified.document,
    );
  } catch {
    throw new MaterializedReleaseDocumentReadError();
  }
}

/** Loads one exact RD and retains the Index identities used to verify it. */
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
