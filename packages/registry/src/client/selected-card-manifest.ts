import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  selectedRegistryCardManifest,
  verifyRegistryIndexBytesAgainstDescriptorV1,
} from '@daoyuan/domain/registry/snapshot';
import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import type { WorkshopConsumerRegistryPinnedBytesV1 } from './consumer-contracts';
import * as Effect from 'effect/Effect';

export type WorkshopConsumerRegistryPreviewReader = Readonly<{
  copyPinnedBytesForPreview(): Promise<WorkshopConsumerRegistryPinnedBytesV1>;
}>;

/** Reads one selected CardManifest from the already pinned, verified Registry snapshot. */
export const readSelectedWorkshopCardManifest = Effect.fn('registry.client.read-selected-card-manifest')(function* (
  registry: WorkshopConsumerRegistryPreviewReader,
  coreVersion: string,
): Effect.fn.Return<PublishedCardManifest, unknown> {
  const pinned = yield* Effect.tryPromise({
    try: () => registry.copyPinnedBytesForPreview(),
    catch: (error) => error,
  });
  const descriptor = yield* Effect.tryPromise({
    try: () => decodeRegistrySnapshotDescriptorCanonicalBytesV1(pinned.descriptorBytes),
    catch: (error) => error,
  });
  const index = yield* Effect.tryPromise({
    try: () => verifyRegistryIndexBytesAgainstDescriptorV1(descriptor.wire, pinned.indexBytes),
    catch: (error) => error,
  });
  const manifest = selectedRegistryCardManifest(index.current, coreVersion);
  if (manifest === undefined) {
    return yield* Effect.fail(new Error('Current CardManifest is absent from the pinned Registry Index'));
  }
  return manifest;
});
