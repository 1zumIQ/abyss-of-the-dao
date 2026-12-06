import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';
import type { PgInsertValue, PgTable } from 'drizzle-orm/pg-core';

import {
  seedWorkshopAuthoringDraft,
  type WorkshopFixtureTarget,
} from '@daoyuan/database/testing/workshop/fixtures';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
} from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopAuthoringDraftSlices,
  workshopPackageReleases,
  workshopPrivateImageObjects,
} from '@daoyuan/database/workshop/schema';
import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';

/**
 * Authoring row seeders for this package's PGlite integration tests. They add
 * the editor's storage encoding and Workshop defaults to the shared seeders in
 * `@daoyuan/database/testing/workshop/fixtures`, and run inside
 * `withReplicaFixtureWrites` too: none relies on a trigger.
 */
type Insert<Table extends PgTable> = PgInsertValue<Table>;
type DatabaseTarget = Readonly<{ execute: WorkshopDatabaseExecutor }>;

function write<Result>(
  target: WorkshopFixtureTarget,
  operation: (database: Pick<WorkshopDatabase, 'insert'>) => Promise<Result>,
): Promise<Result> {
  return 'insert' in target ? operation(target) : target.execute(operation);
}

/** Inserts rows into a table that has no dedicated seeder. */
export function seedRows<Table extends PgTable>(
  target: WorkshopFixtureTarget,
  table: Table,
  rows: Insert<Table> | readonly Insert<Table>[],
): Promise<unknown> {
  return write(target, (database) => database.insert(table).values(rows as Insert<Table>[]));
}

/** The SHA-256 hex and UTF-8 byte length a stored envelope column carries. */
function storedEnvelopeIdentity(envelope: unknown): Readonly<{ hash: string; bytes: number }> {
  const canonical = requireCanonicalJson(envelope);
  return {
    hash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
    bytes: Buffer.byteLength(canonical, 'utf8'),
  };
}

type DraftSeed = Parameters<typeof seedWorkshopAuthoringDraft>[1];

/** An authoring Draft stored from its content, its base being that content. */
export function seedEncodedAuthoringDraft(
  target: WorkshopFixtureTarget,
  seed: Omit<DraftSeed, 'contentEnvelope' | 'contentHash' | 'payloadBytes'> & Readonly<{ draft: unknown }>,
) {
  const { draft, ...columns } = seed;
  const encoded = encodeAuthoringDraftForStorage(draft);
  return seedWorkshopAuthoringDraft(target, {
    ...columns,
    contentEnvelope: encoded.envelope,
    contentHash: encoded.contentHash,
    payloadBytes: encoded.payloadBytes,
  });
}

/**
 * Replaces a Draft's stored content and base with an envelope, valid or not,
 * whose hash and size match it.
 */
export async function storeAuthoringDraftEnvelope(
  target: DatabaseTarget,
  draftId: string,
  envelope: unknown,
  columns: Partial<Pick<typeof workshopAuthoringDrafts.$inferInsert, 'revision' | 'updatedAt'>> = {},
): Promise<void> {
  const { hash, bytes } = storedEnvelopeIdentity(envelope);
  await target.execute((database) => database.update(workshopAuthoringDrafts).set({
    contentEnvelope: envelope,
    contentHash: hash,
    payloadBytes: bytes,
    baseContentHash: hash,
    basePayloadBytes: bytes,
    ...columns,
  }).where(eq(workshopAuthoringDrafts.draftId, draftId)));
}

/** Replaces a Draft's stored content and base with the storage encoding of `draft`. */
export function storeAuthoringDraft(
  target: DatabaseTarget,
  draftId: string,
  draft: unknown,
  columns?: Parameters<typeof storeAuthoringDraftEnvelope>[3],
): Promise<void> {
  return storeAuthoringDraftEnvelope(target, draftId, encodeAuthoringDraftForStorage(draft).envelope, columns);
}

/** A stored Draft slice envelope, valid or not, whose hash and size match it. */
export function seedAuthoringDraftSlice(
  target: WorkshopFixtureTarget,
  seed: Readonly<{
    draftId: string;
    address: AuthoringDraftSliceAddressV2;
    envelope: unknown;
    draftRevision?: number;
  }>,
) {
  const { hash, bytes } = storedEnvelopeIdentity(seed.envelope);
  return seedRows(target, workshopAuthoringDraftSlices, {
    draftId: seed.draftId,
    kind: seed.address.kind,
    itemKey: seed.address.itemKey,
    draftRevision: seed.draftRevision ?? 1,
    valueEnvelope: seed.envelope,
    valueHash: hash,
    valueBytes: bytes,
  });
}

/**
 * An active, normalized private WebP image whose Blob identity derives from
 * its SHA-256.
 */
export function seedPrivateImageObject(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<
      Insert<typeof workshopPrivateImageObjects>,
      'privateObjectId' | 'sourceUploadIntentId' | 'ownerProfileId' | 'pathname' | 'byteLength'
    >
    & Partial<Insert<typeof workshopPrivateImageObjects>>
    & Readonly<{ sha256: string }>,
) {
  return seedRows(target, workshopPrivateImageObjects, {
    environment: 'preview',
    state: 'active',
    blobId: `sha256:${seed.sha256}`,
    mimeType: 'image/webp',
    normalizerVersion: 'static-lossless-webp-v3',
    blurDataUrl: 'data:image/webp;base64,AAAA',
    etag: 'private-etag',
    ...seed,
  });
}

/** A published preview release with a placeholder signed manifest. */
export function seedPackageRelease(
  target: WorkshopFixtureTarget,
  seed:
    & Pick<
      Insert<typeof workshopPackageReleases>,
      | 'releaseId' | 'releasePublicationId' | 'buildId' | 'packageRecordId' | 'contentHash'
      | 'version' | 'displayName' | 'summary' | 'artifactObjectId'
    >
    & Partial<Insert<typeof workshopPackageReleases>>,
) {
  return seedRows(target, workshopPackageReleases, {
    tags: [],
    environment: 'preview',
    manifestEnvelope: { schemaVersion: 1, payload: {}, signature: {} },
    manifestHash: seed.contentHash,
    manifestByteLength: 1,
    signatureAlgorithm: 'Ed25519',
    signingKeyId: 'test-key',
    trustDomain: 'preview',
    ...seed,
  });
}
