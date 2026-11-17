import 'server-only';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import type {
  ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import type { MaterializedRegistrySnapshot } from './registry-reader';

type MaterializedReleaseDocumentFetchOptions = Readonly<{
  cache: 'force-cache';
  expectedByteLength: number;
}>;

export type MaterializedReleaseDocumentByteFetcher = (
  url: string,
  options: MaterializedReleaseDocumentFetchOptions,
) => Promise<Uint8Array>;

export type VerifiedMaterializedReleaseDocumentV1 = Readonly<{
  workshopPackage: RegistryAvailablePackageV6;
  release: RegistryAvailablePackageReleaseV6;
  document: ReleaseDocument;
}>;

export class MaterializedReleaseDocumentReadError extends Error {
  readonly code = 'MATERIALIZED_RELEASE_DOCUMENT_READ_FAILED' as const;

  constructor(options?: ErrorOptions) {
    super('Materialized ReleaseDocument is unavailable', options);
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
): RegistryAvailablePackageV6 {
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
  workshopPackage: RegistryAvailablePackageV6,
  rawVersion: string,
): RegistryAvailablePackageReleaseV6 {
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
    throw new TypeError('Invalid immutable release document locator');
  }
  return resolved;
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
  } catch (cause) {
    throw new MaterializedReleaseDocumentReadError({ cause });
  }
}
