import 'server-only';

import { inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import {
  trustedCatalogSnapshotCodec,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { workshopApprovalCardManifests } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import {
  approvalCardManifestCodec,
  type ApprovalCatalogReferenceV1,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';

/** One stored approval CardManifest: its canonical envelope and that envelope's SHA-256. */
export type ApprovalCardManifestRecord = Readonly<{
  manifestHash: string;
  manifestEnvelope: unknown;
}>;

/** The CardManifests every Plan v5 approval catalog may name share an isolate memo. */
const MAX_REMEMBERED_APPROVAL_CARD_MANIFESTS = 64;
const rememberedCardManifests = new Map<string, TrustedCardManifestV1>();
/** Catalogs this isolate materialized and hashed, so a later comparison skips the hash. */
const verifiedCatalogHashes = new WeakMap<object, string>();

export class ApprovalCatalogIntegrityError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApprovalCatalogIntegrityError';
  }
}

function approvalCatalogHash(catalog: TrustedCatalogSnapshotDataV2): string {
  const remembered = verifiedCatalogHashes.get(catalog);
  if (remembered !== undefined) return remembered;
  // The catalog is already validated; hash its envelope as the review froze it.
  return canonicalJsonIdentity({
    schemaVersion: trustedCatalogSnapshotCodec.schemaVersion,
    data: catalog,
  }).sha256;
}

function verifiedCardManifest(row: ApprovalCardManifestRecord): TrustedCardManifestV1 {
  if (canonicalJsonIdentity(row.manifestEnvelope).sha256 !== row.manifestHash) {
    throw new ApprovalCatalogIntegrityError('Approval CardManifest does not match its hash');
  }
  return deepFreeze(approvalCardManifestCodec.decode(row.manifestEnvelope).data);
}

/**
 * Splits a catalog v2 approval catalog into the reference a plan freezes and
 * the CardManifest rows it names. The plan's `approvalCatalogHash` stays the
 * hash of the whole catalog envelope.
 */
export function approvalCatalogReference(catalog: TrustedCatalogSnapshotDataV2): Readonly<{
  reference: ApprovalCatalogReferenceV1;
  cardManifests: readonly ApprovalCardManifestRecord[];
  approvalCatalogHash: string;
}> {
  const cardManifests = catalog.cardManifests.map((manifest) => {
    const manifestEnvelope = approvalCardManifestCodec.encode(manifest);
    return Object.freeze({
      manifestHash: canonicalJsonIdentity(manifestEnvelope).sha256,
      manifestEnvelope,
    });
  });
  return Object.freeze({
    reference: {
      catalogSchemaVersion: 2 as const,
      cardManifestHashes: cardManifests.map(({ manifestHash }) => manifestHash),
      packages: catalog.packages,
    },
    cardManifests: Object.freeze(cardManifests),
    approvalCatalogHash: approvalCatalogHash(catalog),
  });
}

/**
 * Rebuilds the catalog a reference names from its stored CardManifest rows,
 * verifying each row's hash and the plan's `approvalCatalogHash`.
 */
export function materializeApprovalCatalog(
  reference: ApprovalCatalogReferenceV1,
  expectedHash: string,
  rows: readonly ApprovalCardManifestRecord[],
): TrustedCatalogSnapshotDataV2 {
  const stored = new Map(rows.map((row) => [row.manifestHash, verifiedCardManifest(row)]));
  return materialize(reference, expectedHash, (hash) => stored.get(hash));
}

function materialize(
  reference: ApprovalCatalogReferenceV1,
  expectedHash: string,
  manifestOf: (hash: string) => TrustedCardManifestV1 | undefined,
): TrustedCatalogSnapshotDataV2 {
  const cardManifests = reference.cardManifestHashes.map((hash) => {
    const manifest = manifestOf(hash);
    if (manifest === undefined) {
      throw new ApprovalCatalogIntegrityError('Approval CardManifest is missing');
    }
    return manifest;
  });
  const catalog = Object.freeze({ cardManifests, packages: reference.packages });
  if (approvalCatalogHash(catalog) !== expectedHash) {
    throw new ApprovalCatalogIntegrityError('Approval catalog does not match its hash');
  }
  verifiedCatalogHashes.set(catalog, expectedHash);
  return catalog;
}

function remember(hash: string, manifest: TrustedCardManifestV1): void {
  if (rememberedCardManifests.size >= MAX_REMEMBERED_APPROVAL_CARD_MANIFESTS) {
    rememberedCardManifests.delete(rememberedCardManifests.keys().next().value!);
  }
  rememberedCardManifests.set(hash, manifest);
}

/**
 * The stored CardManifest rows a Plan v5 reference names that this isolate has
 * not verified yet. A plan that embeds its catalog reads none.
 */
export const readApprovalCardManifests = Effect.fn('publication.read-approval-card-manifests')(function* (
  transaction: WorkshopDatabaseTransaction,
  plan: FrozenPublicationPlan,
): Effect.fn.Return<readonly ApprovalCardManifestRecord[], unknown> {
  const missing = plan.approvalCatalogReference?.cardManifestHashes
    .filter((hash) => !rememberedCardManifests.has(hash)) ?? [];
  if (missing.length === 0) return [];
  return yield* awaitPort(transaction.select({
    manifestHash: workshopApprovalCardManifests.manifestHash,
    manifestEnvelope: workshopApprovalCardManifests.manifestEnvelope,
  }).from(workshopApprovalCardManifests).where(
    inArray(workshopApprovalCardManifests.manifestHash, missing),
  ));
});

/**
 * The approval catalog a decoded plan froze: the embedded catalog of a plan
 * before v5, or a Plan v5 reference materialized from `rows` and the
 * CardManifests this isolate verified earlier. Throws when a row or the
 * catalog does not match its hash.
 */
export function approvalCatalogOf(
  plan: FrozenPublicationPlan,
  rows: readonly ApprovalCardManifestRecord[],
): TrustedCatalogSnapshotDataV2 {
  if (plan.approvalCatalogReference === undefined) {
    const embedded = plan.approvalCatalog;
    return embedded.schemaVersion === 2
      ? embedded.data
      : trustedCatalogSnapshotCodec.decode(embedded).data;
  }
  const read = new Map(rows.map((row) => [row.manifestHash, verifiedCardManifest(row)]));
  const catalog = materialize(
    plan.approvalCatalogReference,
    plan.approvalCatalogHash,
    (hash) => read.get(hash) ?? rememberedCardManifests.get(hash),
  );
  for (const [hash, manifest] of read) remember(hash, manifest);
  return catalog;
}

/** Whether `catalog` is the approval catalog `plan` froze. */
export function isApprovalCatalogOf(
  plan: FrozenPublicationPlan,
  catalog: TrustedCatalogSnapshotDataV2,
): boolean {
  if (plan.approvalCatalogReference !== undefined) {
    return approvalCatalogHash(catalog) === plan.approvalCatalogHash;
  }
  const embedded = plan.approvalCatalog.schemaVersion === 2
    ? plan.approvalCatalog.data
    : trustedCatalogSnapshotCodec.decode(plan.approvalCatalog).data;
  return catalog === embedded || canonicalJsonEquals(catalog, embedded);
}

/** Stores the CardManifests an approval names; a row already stored is the same bytes. */
export const storeApprovalCardManifests = Effect.fn('publication.store-approval-card-manifests')(function* (
  transaction: WorkshopDatabaseTransaction,
  cardManifests: readonly ApprovalCardManifestRecord[],
): Effect.fn.Return<void, unknown> {
  if (cardManifests.length === 0) return;
  yield* awaitPort(transaction.insert(workshopApprovalCardManifests).values(
    cardManifests.map(({ manifestHash, manifestEnvelope }) => ({ manifestHash, manifestEnvelope })),
  ).onConflictDoNothing({ target: workshopApprovalCardManifests.manifestHash }));
});
