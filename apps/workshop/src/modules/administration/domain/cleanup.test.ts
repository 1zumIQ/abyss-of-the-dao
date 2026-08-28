import { describe, expect, it } from 'vitest';

import {
  cleanupReprocessCommandCodec,
  privateObjectGcReprocessAuditCodec,
  publicationCleanupReprocessAuditCodec,
  uploadExpiryReprocessAuditCodec,
  workshopUploadCleanupListResponseCodec,
} from './cleanup';

const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const cleanupBatchId = '019b1022-8a8e-7a86-96e8-3d458ac39603';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39604';
const outboxId = '019b1022-8a8e-7a86-96e8-3d458ac39605';

describe('Workshop cleanup administration contracts', () => {
  it('keeps the browser command current-only and narrow', () => {
    expect(cleanupReprocessCommandCodec.encode({ clientRequestId })).toEqual({
      schemaVersion: 1,
      data: { clientRequestId },
    });
    expect(cleanupReprocessCommandCodec.safeDecode({
      schemaVersion: 2,
      data: { clientRequestId },
    }).success).toBe(false);
  });

  it('keeps lane audit identities distinct', () => {
    expect(uploadExpiryReprocessAuditCodec.encode({
      clientRequestId,
      uploadIntentId,
      outboxId,
    }).data).toEqual({ clientRequestId, uploadIntentId, outboxId });
    expect(privateObjectGcReprocessAuditCodec.encode({
      clientRequestId,
      privateObjectId,
      outboxId,
    }).data).toEqual({ clientRequestId, privateObjectId, outboxId });
    expect(publicationCleanupReprocessAuditCodec.encode({
      clientRequestId,
      cleanupBatchId,
      outboxId,
    }).data).toEqual({ clientRequestId, cleanupBatchId, outboxId });
    expect(uploadExpiryReprocessAuditCodec.safeDecode(
      privateObjectGcReprocessAuditCodec.encode({
        clientRequestId,
        privateObjectId,
        outboxId,
      }),
    ).success).toBe(false);
  });

  it('does not emit transport identity from an administration list', () => {
    const itemWithTransport = {
      uploadIntentId,
      title: '示例 MOD 的资源上传',
      packageLabel: 'mod:publisher.example',
      publisherLabel: '发布者',
      state: 'expired' as const,
      plannedAt: '2026-08-16T01:00:00.000Z',
      overdueMilliseconds: 7_200_000,
      latestAttemptAt: '2026-08-16T02:00:00.000Z',
      attemptCount: 2,
      failureSummary: 'OBJECT_DELETE_FAILED',
      scheduling: true,
      outboxId,
      topic: 'asset_expiry',
    };
    const encoded = workshopUploadCleanupListResponseCodec.encode({
      items: [itemWithTransport],
      nextCursor: null,
    });
    expect(encoded.data.items[0]).not.toHaveProperty('outboxId');
    expect(encoded.data.items[0]).not.toHaveProperty('latestAttemptAt');
    expect(encoded.data.items[0]).not.toHaveProperty('attemptCount');
    expect(encoded.data.items[0]).not.toHaveProperty('failureSummary');
    expect(JSON.stringify(encoded)).not.toContain('asset_expiry');
  });
});
