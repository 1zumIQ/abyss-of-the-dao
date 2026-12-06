import { migrateRegistrySnapshotDescriptorWireToCurrent } from '@daoyuan/domain/registry/snapshot';
import type { WorkshopRegistrySnapshotHandle } from '../src/client/snapshot-client';

export const createdAt = Date.parse('2026-07-20T00:00:00.000Z');
export const expiresAt = Date.parse('2026-07-27T00:00:00.000Z');
export const contentBaseUrl = 'https://workshop-content.example/';

/** Already accepted snapshot supplied to consumer session tests. */
export function snapshotHandle(
  index: WorkshopRegistrySnapshotHandle['index'],
  generation: string,
  indexSha256: string,
  descriptorBytes: Uint8Array,
  indexBytes: Uint8Array,
): WorkshopRegistrySnapshotHandle {
  const descriptor = migrateRegistrySnapshotDescriptorWireToCurrent({
    schemaVersion: 1, trustDomain: 'preview', generation, indexSha256, contentBaseUrl,
    createdAt: new Date(createdAt).toISOString(), expiresAt: new Date(expiresAt).toISOString(),
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`, indexByteLength: indexBytes.byteLength,
    signature: { algorithm: 'Ed25519', keyId: 'preview-registry-v1', value: 'A'.repeat(86) },
  });
  const isFreshAt = (at: number) => at >= createdAt && at < expiresAt;
  return {
    descriptor, index, identity: { trustDomain: 'preview', generation, indexSha256 },
    expiresAtEpochMilliseconds: expiresAt, isFreshAt,
    copyDescriptorBytes: () => Uint8Array.from(descriptorBytes),
    copyIndexBytes: () => Uint8Array.from(indexBytes),
    assertFreshAt(at) { if (!isFreshAt(at)) throw new Error('snapshot expired'); },
  };
}
