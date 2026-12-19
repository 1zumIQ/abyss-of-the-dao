import 'server-only';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import type {
  ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import {
  registryPackageById,
  registryReleaseByVersion,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
} from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import type {
  MaterializedRegistrySnapshot,
  MaterializedReleaseDocumentEvidence,
} from './registry-reader';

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
  const workshopPackage = registryPackageById(snapshot.index, packageId.data);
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
  const release = registryReleaseByVersion(workshopPackage, version.data);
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

/**
 * Loads one exact RD and retains the Index identities used to verify it.
 * Package visibility and release admission are checked against `snapshot` on
 * every call; `evidence` may only supply the document verified under it.
 */
export const readVerifiedMaterializedReleaseDocument = Effect.fn(
  'registry.materialized.read-release-document',
)(function* (
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
  rawVersion: string,
  fetchBytes: MaterializedReleaseDocumentByteFetcher,
  admission: 'listed' | 'available' = 'listed',
  evidence?: MaterializedReleaseDocumentEvidence,
): Effect.fn.Return<VerifiedMaterializedReleaseDocumentV1, unknown> {
  const workshopPackage = requireVisiblePackage(snapshot, rawPackageId);
  const release = requireRelease(workshopPackage, rawVersion);
  if (admission === 'available' && release.availability !== 'available') {
    throw registryNotFound('RELEASE_NOT_FOUND');
  }
  const verify = Effect.suspend(() => {
    const documentUrl = resolveImmutableContentUrl(
      snapshot.descriptor.contentBaseUrl,
      release.releaseDocument.pathname,
    );
    return Effect.tryPromise({
      try: () => fetchBytes(documentUrl, Object.freeze({
        cache: 'force-cache',
        expectedByteLength: release.releaseDocument.byteLength,
      })),
      catch: (cause) => cause,
    });
  }).pipe(
    Effect.flatMap((bytes) => Effect.tryPromise({
      try: () => verifyReleaseDocumentBytesAgainstIndexReleaseV1(workshopPackage, release.version, bytes),
      catch: (cause) => cause,
    })),
    Effect.map((verified) => verified.wire),
    Effect.catchDefect(Effect.fail),
    Effect.mapError((cause) => new MaterializedReleaseDocumentReadError({ cause })),
  );
  const document = yield* (evidence === undefined ? verify : evidence.reuse(snapshot, {
    packageId: workshopPackage.packageId,
    version: release.version,
    byteLength: release.releaseDocument.byteLength,
  }, verify));
  return Object.freeze({ workshopPackage, release, document });
}, Effect.catchDefect(Effect.fail));

/** The Promise port of {@link readVerifiedMaterializedReleaseDocument} for hosts that inject it. */
export function loadVerifiedMaterializedReleaseDocument(
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
  rawVersion: string,
  fetchBytes: MaterializedReleaseDocumentByteFetcher,
  admission: 'listed' | 'available' = 'listed',
  evidence?: MaterializedReleaseDocumentEvidence,
): Promise<VerifiedMaterializedReleaseDocumentV1> {
  return runServerEffect(readVerifiedMaterializedReleaseDocument(
    snapshot, rawPackageId, rawVersion, fetchBytes, admission, evidence,
  ));
}
