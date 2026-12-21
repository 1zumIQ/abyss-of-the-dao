import 'server-only';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  RegistryPackageNotFound,
  RegistryReleaseNotFound,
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

import { portStep } from '@daoyuan/effect-kit/ports';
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

/**
 * Why a ReleaseDocument read fails. The two refusals answer for the current
 * Index and are the caller's to recover from; the read error is an object that
 * could not be fetched or verified, with the reason as its `cause`. Anything
 * else is a defect. An Effect consumer declares which of these it leaves, so a
 * failure added here is a type error in each until it is handled.
 */
export type MaterializedReleaseDocumentFailure =
  | RegistryPackageNotFound
  | RegistryReleaseNotFound
  | MaterializedReleaseDocumentReadError;

const unreadableDocument = (cause: unknown) => new MaterializedReleaseDocumentReadError({ cause });

function requireVisiblePackage(
  snapshot: MaterializedRegistrySnapshot,
  rawPackageId: string,
): Effect.Effect<RegistryAvailablePackageV6, RegistryPackageNotFound> {
  const packageId = packageIdSchemaV1.safeParse(rawPackageId);
  const workshopPackage = packageId.success ? registryPackageById(snapshot.index, packageId.data) : undefined;
  return workshopPackage?.availability === 'available'
    ? Effect.succeed(workshopPackage)
    : Effect.fail(new RegistryPackageNotFound());
}

function requireRelease(
  workshopPackage: RegistryAvailablePackageV6,
  rawVersion: string,
  admission: 'listed' | 'available',
): Effect.Effect<RegistryAvailablePackageReleaseV6, RegistryReleaseNotFound> {
  const version = packageVersionSchema.safeParse(rawVersion);
  const release = version.success ? registryReleaseByVersion(workshopPackage, version.data) : undefined;
  return release && (admission === 'listed' || release.availability === 'available')
    ? Effect.succeed(release)
    : Effect.fail(new RegistryReleaseNotFound());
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
): Effect.fn.Return<VerifiedMaterializedReleaseDocumentV1, MaterializedReleaseDocumentFailure> {
  const workshopPackage = yield* requireVisiblePackage(snapshot, rawPackageId);
  const release = yield* requireRelease(workshopPackage, rawVersion, admission);
  const verify = portStep(() => fetchBytes(
    resolveImmutableContentUrl(snapshot.descriptor.contentBaseUrl, release.releaseDocument.pathname),
    Object.freeze({
      cache: 'force-cache',
      expectedByteLength: release.releaseDocument.byteLength,
    }),
  ), unreadableDocument).pipe(
    Effect.flatMap((bytes) => portStep(
      () => verifyReleaseDocumentBytesAgainstIndexReleaseV1(workshopPackage, release.version, bytes),
      unreadableDocument,
    )),
    Effect.map((verified) => verified.wire),
  );
  const document = yield* (evidence === undefined ? verify : evidence.reuse(snapshot, {
    packageId: workshopPackage.packageId,
    version: release.version,
    byteLength: release.releaseDocument.byteLength,
  }, verify));
  return Object.freeze({ workshopPackage, release, document });
});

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
