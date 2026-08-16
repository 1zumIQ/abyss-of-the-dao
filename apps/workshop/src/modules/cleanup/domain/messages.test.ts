import { describe, expect, it } from 'vitest';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
} from '@/modules/cleanup/domain';

const ids = {
  outbox: '019b1022-8a8e-7a86-96e8-3d458ac31001',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac31002',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac31003',
  cleanupBatch: '019b1022-8a8e-7a86-96e8-3d458ac31004',
} as const;

describe('Workshop cleanup Queue messages', () => {
  it.each([
    [assetExpiryMessageCodec, assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.uploadIntent,
    })],
    [assetGcMessageCodec, assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    })],
    [publicationCleanupMessageCodec, publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    })],
  ] as const)('round-trips only its current V1 envelope', (codec, envelope) => {
    expect(codec.decode(envelope)).toEqual(envelope);
    expect(codec.safeDecode({ ...envelope, schemaVersion: 2 }).success).toBe(false);
  });

  it('keeps the three lane identities structurally isolated', () => {
    const expiry = assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.uploadIntent,
    });
    expect(assetGcMessageCodec.safeDecode(expiry).success).toBe(false);
    expect(publicationCleanupMessageCodec.safeDecode(expiry).success).toBe(false);
  });
});
