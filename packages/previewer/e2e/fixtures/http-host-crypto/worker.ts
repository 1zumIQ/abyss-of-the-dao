import { hasNativeSubtleCrypto } from '@daoyuan/crypto/native';
import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
} from '@daoyuan/domain/registry/snapshot';
import { startWorkshopPreviewWorker } from '@daoyuan/previewer/workshop/worker/workshop-preview.worker';

declare const FIXTURE_KEY_ID: string;
declare const FIXTURE_RAW_PUBLIC_KEY: readonly number[];

globalThis.postMessage({ workerContext: { secureContext: isSecureContext, nativeSubtle: hasNativeSubtleCrypto() } });

// The production entry seam. The acceptor replaces only the build-time trust root with this
// fixture's key; signature and index verification are the real Domain operations.
startWorkshopPreviewWorker(
  () => { throw new Error('This acceptance does not reach the resolver.'); },
  async ({ descriptorBytes, indexBytes, observedAtEpochMilliseconds }) => {
    const descriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(descriptorBytes);
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(descriptor.wire, {
      trustDomain: 'preview',
      keyId: FIXTURE_KEY_ID,
      rawPublicKey: Uint8Array.from(FIXTURE_RAW_PUBLIC_KEY),
    });
    assertRegistrySnapshotDescriptorFreshAtV1(descriptor.wire, observedAtEpochMilliseconds);
    const index = await verifyRegistryIndexBytesAgainstDescriptorV1(descriptor.wire, indexBytes);
    return Object.freeze({ descriptor: descriptor.wire, index });
  },
);
