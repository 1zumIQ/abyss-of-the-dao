import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
} from './messages';

const ids = {
  outbox: '019b1022-8a8e-7a86-96e8-3d458ac31001',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac31002',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac31003',
  cleanupBatch: '019b1022-8a8e-7a86-96e8-3d458ac31004',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac31005',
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
    [scriptReviewReportCleanupMessageCodec, scriptReviewReportCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      packageRecordId: ids.packageRecord,
    })],
  ] as const)('round-trips only its current V1 envelope', (codec, envelope) => {
    expect(codec.decode(envelope)).toEqual(envelope);
    expect(codec.safeDecode({ ...envelope, schemaVersion: 2 }).success).toBe(false);
  });

  it('keeps the lane identities structurally isolated', () => {
    const expiry = assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.uploadIntent,
    });
    expect(assetGcMessageCodec.safeDecode(expiry).success).toBe(false);
    expect(publicationCleanupMessageCodec.safeDecode(expiry).success).toBe(false);
    expect(scriptReviewReportCleanupMessageCodec.safeDecode(expiry).success).toBe(false);
    const reports = scriptReviewReportCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      packageRecordId: ids.packageRecord,
    });
    expect(publicationCleanupMessageCodec.safeDecode(reports).success).toBe(false);
  });

  it('reads the shipped frozen v1 Queue message bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 outbox writers; each lane codec
    // is single-version, so the fixtures pin the current readers against them.
    expect(decodeFrozenBytes(
      assetExpiryMessageCodec,
      '{"schemaVersion":1,"data":{"outboxId":"019b1022-8a8e-7a86-96e8-3d458ac31001","uploadIntentId":"019b1022-8a8e-7a86-96e8-3d458ac31002"}}',
    )).toEqual({
      schemaVersion: 1,
      data: { outboxId: ids.outbox, uploadIntentId: ids.uploadIntent },
    });
    expect(decodeFrozenBytes(
      assetGcMessageCodec,
      '{"schemaVersion":1,"data":{"outboxId":"019b1022-8a8e-7a86-96e8-3d458ac31001","privateObjectId":"019b1022-8a8e-7a86-96e8-3d458ac31003"}}',
    )).toEqual({
      schemaVersion: 1,
      data: { outboxId: ids.outbox, privateObjectId: ids.privateObject },
    });
    expect(decodeFrozenBytes(
      publicationCleanupMessageCodec,
      '{"schemaVersion":1,"data":{"outboxId":"019b1022-8a8e-7a86-96e8-3d458ac31001","cleanupBatchId":"019b1022-8a8e-7a86-96e8-3d458ac31004"}}',
    )).toEqual({
      schemaVersion: 1,
      data: { outboxId: ids.outbox, cleanupBatchId: ids.cleanupBatch },
    });
    expect(decodeFrozenBytes(
      scriptReviewReportCleanupMessageCodec,
      '{"schemaVersion":1,"data":{"outboxId":"019b1022-8a8e-7a86-96e8-3d458ac31001","packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac31005"}}',
    )).toEqual({
      schemaVersion: 1,
      data: { outboxId: ids.outbox, packageRecordId: ids.packageRecord },
    });
  });
});
