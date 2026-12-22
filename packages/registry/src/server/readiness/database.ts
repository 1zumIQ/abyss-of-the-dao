import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { sql } from 'drizzle-orm';

import type {
  WorkshopDatabaseEnvironment,
  WorkshopDatabaseExecutor,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { onDatabase, portStep } from '@daoyuan/effect-kit/ports';

type RegistryReadinessDatabaseRow = Readonly<{
  snapshotId: string;
  snapshotIndexObjectId: string;
  snapshotEnvironment: PackageReleaseEnvironment;
  snapshotTrustDomain: string;
  snapshotGeneration: string;
  snapshotStatus: string;
  snapshotDescriptorEnvelope: unknown;
  snapshotDescriptorHash: string | null;
  snapshotPublishedPointerEtag: string | null;
  indexObjectId: string;
  indexObjectEnvironment: PackageReleaseEnvironment;
  indexObjectTrustDomain: string;
  indexObjectKind: string;
  indexObjectPathname: string;
  indexObjectCanonicalSha256: string;
  indexObjectCanonicalByteLength: string;
  indexObjectStatus: string;
  indexObjectUrl: string | null;
  indexObjectEtag: string | null;
}>;

export type WorkshopRegistryReadinessDurableState = Readonly<{
  snapshot: Readonly<{
    snapshotId: string;
    indexObjectId: string;
    environment: PackageReleaseEnvironment;
    trustDomain: string;
    generation: string;
    status: string;
    descriptorEnvelope: unknown;
    descriptorHash: string | null;
    publishedPointerEtag: string | null;
  }>;
  indexObject: Readonly<{
    objectId: string;
    environment: PackageReleaseEnvironment;
    trustDomain: string;
    kind: string;
    pathname: string;
    canonicalSha256: string;
    canonicalByteLength: number;
    status: string;
    url: string | null;
    etag: string | null;
  }>;
}>;

export type WorkshopRegistryReadinessDatabasePort = Readonly<{
  environment: PackageReleaseEnvironment;
  readState: (
    options: Readonly<{ signal: AbortSignal; generation?: string }>,
  ) => Promise<WorkshopRegistryReadinessDurableState | null>;
}>;

/**
 * Reads one joined snapshot/Index at the current head, or pins the generation
 * observed by the pointer. Relational bindings stay owned by database constraints.
 */
export function createDrizzleRegistryReadinessDatabasePort(
  environment: WorkshopDatabaseEnvironment,
  execute: WorkshopDatabaseExecutor,
): WorkshopRegistryReadinessDatabasePort {
  return Object.freeze({
    environment,
    readState: ({ generation }) => runServerEffect(onDatabase(execute, (database) => portStep(
      () => database.execute<RegistryReadinessDatabaseRow>(sql`
        select
          snapshot.snapshot_id as "snapshotId",
          snapshot.index_object_id as "snapshotIndexObjectId",
          snapshot.environment as "snapshotEnvironment",
          snapshot.trust_domain as "snapshotTrustDomain",
          snapshot.generation::text as "snapshotGeneration",
          snapshot.status as "snapshotStatus",
          snapshot.descriptor_envelope as "snapshotDescriptorEnvelope",
          snapshot.descriptor_hash as "snapshotDescriptorHash",
          snapshot.published_pointer_etag as "snapshotPublishedPointerEtag",
          index_object.object_id as "indexObjectId",
          index_object.environment as "indexObjectEnvironment",
          index_object.trust_domain as "indexObjectTrustDomain",
          index_object.kind as "indexObjectKind",
          index_object.pathname as "indexObjectPathname",
          index_object.canonical_sha256 as "indexObjectCanonicalSha256",
          index_object.canonical_byte_length::text as "indexObjectCanonicalByteLength",
          index_object.status as "indexObjectStatus",
          index_object.url as "indexObjectUrl",
          index_object.etag as "indexObjectEtag"
        from public.workshop_registry_snapshots as snapshot
        inner join public.workshop_registry_objects as index_object
          on index_object.object_id = snapshot.index_object_id
          and index_object.environment = snapshot.environment
        where snapshot.environment = ${environment}
          and snapshot.trust_domain = ${environment}
          and ${generation === undefined
            ? sql`snapshot.snapshot_id = (select snapshot_id from public.workshop_registry_heads
                where trust_domain = ${environment})`
            : sql`snapshot.generation = ${generation}::bigint`}
        limit 1
      `),
    ).pipe(Effect.map((result) => {
      const [row] = result.rows;
      if (!row) return null;
      return Object.freeze({
        snapshot: Object.freeze({
          snapshotId: row.snapshotId,
          indexObjectId: row.snapshotIndexObjectId,
          environment: row.snapshotEnvironment,
          trustDomain: row.snapshotTrustDomain,
          generation: row.snapshotGeneration,
          status: row.snapshotStatus,
          descriptorEnvelope: row.snapshotDescriptorEnvelope,
          descriptorHash: row.snapshotDescriptorHash,
          publishedPointerEtag: row.snapshotPublishedPointerEtag,
        }),
        indexObject: Object.freeze({
          objectId: row.indexObjectId,
          environment: row.indexObjectEnvironment,
          trustDomain: row.indexObjectTrustDomain,
          kind: row.indexObjectKind,
          pathname: row.indexObjectPathname,
          canonicalSha256: row.indexObjectCanonicalSha256,
          canonicalByteLength: Number(row.indexObjectCanonicalByteLength),
          status: row.indexObjectStatus,
          url: row.indexObjectUrl,
          etag: row.indexObjectEtag,
        }),
      });
    })))),
  });
}
