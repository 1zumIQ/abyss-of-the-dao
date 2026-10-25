import 'server-only';

import { sql } from 'drizzle-orm';

import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';

import type { WorkshopMonitoringEnvironment } from './enablement';

type RegistryReadinessDatabaseRow = Readonly<{
  headSnapshotId: string;
  headTrustDomain: string;
  snapshotId: string;
  snapshotIndexObjectId: string;
  snapshotEnvironment: 'preview' | 'production';
  snapshotTrustDomain: string;
  snapshotGeneration: string;
  snapshotIndexPathname: string;
  snapshotIndexSha256: string;
  snapshotIndexByteLength: string;
  snapshotStatus: string;
  snapshotDescriptorEnvelope: unknown;
  snapshotDescriptorHash: string | null;
  snapshotPublishedPointerEtag: string | null;
  indexObjectId: string;
  indexObjectEnvironment: 'preview' | 'production';
  indexObjectTrustDomain: string;
  indexObjectKind: string;
  indexObjectPathname: string;
  indexObjectCanonicalSha256: string;
  indexObjectCanonicalByteLength: string;
  indexObjectStatus: string;
  indexObjectUrl: string | null;
  indexObjectEtag: string | null;
}>;

function safePositiveInteger(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new TypeError('Workshop Registry readiness database row is invalid');
  }
  return parsed;
}

export type WorkshopRegistryReadinessDurableState = Readonly<{
  head: Readonly<{
    snapshotId: string;
    trustDomain: string;
  }>;
  snapshot: Readonly<{
    snapshotId: string;
    indexObjectId: string;
    environment: 'preview' | 'production';
    trustDomain: string;
    generation: string;
    indexPathname: string;
    indexSha256: string;
    indexByteLength: number;
    status: string;
    descriptorEnvelope: unknown;
    descriptorHash: string | null;
    publishedPointerEtag: string | null;
  }>;
  indexObject: Readonly<{
    objectId: string;
    environment: 'preview' | 'production';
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
  environment: 'preview' | 'production';
  readCurrentState: (
    options: Readonly<{ signal: AbortSignal }>,
  ) => Promise<WorkshopRegistryReadinessDurableState | null>;
}>;

/**
 * Reads the three durable rows that authorize the mutable Registry pointer.
 * Validation remains with the probe so injected ports and database corruption
 * are held to the same fail-closed contract.
 */
export function createDrizzleRegistryReadinessDatabasePort(
  runtimeEnvironment: WorkshopMonitoringEnvironment,
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopRegistryReadinessDatabasePort {
  const config = resolveWorkshopRuntimeDatabaseConfig(runtimeEnvironment);
  return Object.freeze({
    environment: config.environment,
    readCurrentState: async () => execute(async (database) => {
      const result = await database.execute<RegistryReadinessDatabaseRow>(sql`
        select
          head.snapshot_id as "headSnapshotId",
          head.trust_domain as "headTrustDomain",
          snapshot.snapshot_id as "snapshotId",
          snapshot.index_object_id as "snapshotIndexObjectId",
          snapshot.environment as "snapshotEnvironment",
          snapshot.trust_domain as "snapshotTrustDomain",
          snapshot.generation::text as "snapshotGeneration",
          snapshot.index_pathname as "snapshotIndexPathname",
          snapshot.index_sha256 as "snapshotIndexSha256",
          snapshot.index_byte_length::text as "snapshotIndexByteLength",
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
        from public.workshop_registry_heads as head
        inner join public.workshop_registry_snapshots as snapshot
          on snapshot.snapshot_id = head.snapshot_id
        inner join public.workshop_registry_objects as index_object
          on index_object.object_id = snapshot.index_object_id
        where head.trust_domain = ${config.environment}
        limit 2
      `);

      if (result.rows.length !== 1) {
        return null;
      }
      const [row] = result.rows;
      return Object.freeze({
        head: Object.freeze({
          snapshotId: row.headSnapshotId,
          trustDomain: row.headTrustDomain,
        }),
        snapshot: Object.freeze({
          snapshotId: row.snapshotId,
          indexObjectId: row.snapshotIndexObjectId,
          environment: row.snapshotEnvironment,
          trustDomain: row.snapshotTrustDomain,
          generation: row.snapshotGeneration,
          indexPathname: row.snapshotIndexPathname,
          indexSha256: row.snapshotIndexSha256,
          indexByteLength: safePositiveInteger(row.snapshotIndexByteLength),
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
          canonicalByteLength: safePositiveInteger(
            row.indexObjectCanonicalByteLength,
          ),
          status: row.indexObjectStatus,
          url: row.indexObjectUrl,
          etag: row.indexObjectEtag,
        }),
      });
    }, runtimeEnvironment),
  });
}
