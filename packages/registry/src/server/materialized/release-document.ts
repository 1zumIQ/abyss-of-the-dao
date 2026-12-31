import 'server-only';

import {
  RegistryPackageNotFound,
  RegistryReleaseNotFound,
} from '@daoyuan/registry/domain/errors';
import { findVisiblePackage, findVisibleRelease } from '@daoyuan/registry/domain/visible-release';
import type {
  ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { assertRegistrySnapshotDescriptorFreshAtV1, RegistrySnapshotFreshnessError, verifyReleaseDocumentBytesAgainstIndexReleaseV1 } from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema, registryContentUrl } from '@daoyuan/domain/registry/authority';
import type {
  RegistryAvailablePackageReleaseV6,
  RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

import { declareFailures, portStep } from '@daoyuan/effect-kit/ports';

import type { WorkshopMaterializedRegistryRuntime } from './read-runtime';
import {
  declareSnapshotReadFailure,
  type MaterializedRegistryByteFetcher,
  type MaterializedRegistrySnapshot,
  type MaterializedReleaseDocumentEvidence,
  type MaterializedReleaseDocumentEvidenceKey,
} from './registry-reader';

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

function resolveImmutableContentUrl(contentBaseUrl: string, pathname: string): string {
  const baseUrl = registryContentBaseUrlSchema.parse(contentBaseUrl);
  const resolved = registryContentUrl(baseUrl, pathname);
  if (resolved === null) {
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
  fetchBytes: MaterializedRegistryByteFetcher,
  admission: Parameters<typeof findVisibleRelease>[2] = 'listed',
  evidence?: MaterializedReleaseDocumentEvidence,
): Effect.fn.Return<VerifiedMaterializedReleaseDocumentV1, MaterializedReleaseDocumentFailure> {
  const workshopPackage = findVisiblePackage(snapshot.index, rawPackageId);
  if (workshopPackage === null) return yield* Effect.fail(new RegistryPackageNotFound());
  const release = findVisibleRelease(workshopPackage, rawVersion, admission);
  if (release === null) return yield* Effect.fail(new RegistryReleaseNotFound());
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

export type MaterializedReleaseReader = Pick<
  WorkshopMaterializedRegistryRuntime, 'loadSnapshot' | 'fetchReleaseDocumentBytes' | 'releaseDocuments'
>;

/**
 * Interactive reads must still be admitted after waiting for immutable bytes.
 * An absent release is a normal miss. Expiry and integrity failures propagate.
 */
export const readFreshMaterializedReleaseDocument = Effect.fn(
  'registry.materialized.read-fresh-release',
)(function* (
  reader: MaterializedReleaseReader,
  identity: Pick<MaterializedReleaseDocumentEvidenceKey, 'packageId' | 'version'>,
  admission: Parameters<typeof findVisibleRelease>[2],
) {
  const snapshot = yield* portStep(() => reader.loadSnapshot(), declareSnapshotReadFailure);
  const fresh = Clock.currentTimeMillis.pipe(Effect.flatMap(now => declareFailures(
    Effect.try({
      try: () => assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, now),
      catch: (cause) => cause,
    }),
    (raised) => raised instanceof RegistrySnapshotFreshnessError ? raised : undefined,
  )));
  yield* fresh;
  const verified = yield* readVerifiedMaterializedReleaseDocument(
    snapshot, identity.packageId, identity.version, reader.fetchReleaseDocumentBytes, admission, reader.releaseDocuments,
  ).pipe(
    // A hidden or missing release is an expected miss for a pinned client.
    Effect.catchTags({
      RegistryPackageNotFound: () => Effect.succeed(null),
      RegistryReleaseNotFound: () => Effect.succeed(null),
    }),
  );
  if (!verified) return null;
  yield* fresh;
  return { ...verified, contentBaseUrl: snapshot.descriptor.contentBaseUrl };
});
