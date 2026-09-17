import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  cleanupReprocessCommandCodec,
  privateObjectGcReprocessAuditCodec,
  publicationCleanupReprocessAuditCodec,
  uploadExpiryReprocessAuditCodec,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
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

  it('reads the shipped frozen v1 cleanup bytes at the current reader', () => {
    // Frozen bytes of the release-revision v1 writers; every cleanup
    // administration codec is single-version, so each fixture pins the current
    // reader against the historical envelope shape.
    expect(decodeFrozenBytes(
      workshopUploadCleanupListResponseCodec,
      '{"schemaVersion":1,"data":{"items":[{"uploadIntentId":"019b1022-8a8e-7a86-96e8-3d458ac39601","title":"示例 MOD 的资源上传","packageLabel":"mod:publisher.example","publisherLabel":"发布者","state":"expired","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":7200000,"scheduling":true}],"nextCursor":null}}',
    ).data.items[0]).toMatchObject({
      uploadIntentId,
      state: 'expired',
      plannedAt: '2026-08-16T01:00:00.000Z',
      scheduling: true,
    });
    expect(decodeFrozenBytes(
      workshopPrivateObjectCleanupListResponseCodec,
      '{"schemaVersion":1,"data":{"items":[{"privateObjectId":"019b1022-8a8e-7a86-96e8-3d458ac39602","title":"私有对象清理","packageLabel":null,"publisherLabel":null,"state":"pending_delete","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":0,"scheduling":false,"latestAttemptAt":"2026-08-16T02:00:00.000Z","attemptCount":1,"failureSummary":"OBJECT_DELETE_FAILED"}],"nextCursor":null}}',
    ).data.items[0]).toMatchObject({
      privateObjectId,
      state: 'pending_delete',
      attemptCount: 1,
      failureSummary: 'OBJECT_DELETE_FAILED',
    });
    expect(decodeFrozenBytes(
      cleanupReprocessCommandCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604"}}',
    )).toEqual({ schemaVersion: 1, data: { clientRequestId } });
    expect(decodeFrozenBytes(
      workshopPublicationCleanupReprocessResponseCodec,
      '{"schemaVersion":1,"data":{"result":"reprocessing_scheduled","view":{"cleanupBatchId":"019b1022-8a8e-7a86-96e8-3d458ac39603","title":"发布清理批次","packageLabel":"mod:publisher.example","publisherLabel":"发布者","state":"planned","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":0,"scheduling":true,"latestAttemptAt":null,"attemptCount":0,"failureSummary":null}}}',
    ).data).toMatchObject({ result: 'reprocessing_scheduled' });
    expect(decodeFrozenBytes(
      uploadExpiryReprocessAuditCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604","uploadIntentId":"019b1022-8a8e-7a86-96e8-3d458ac39601","outboxId":"019b1022-8a8e-7a86-96e8-3d458ac39605"}}',
    ).data).toEqual({ clientRequestId, uploadIntentId, outboxId });
    expect(decodeFrozenBytes(
      privateObjectGcReprocessAuditCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604","privateObjectId":"019b1022-8a8e-7a86-96e8-3d458ac39602","outboxId":"019b1022-8a8e-7a86-96e8-3d458ac39605"}}',
    ).data).toEqual({ clientRequestId, privateObjectId, outboxId });
    expect(decodeFrozenBytes(
      publicationCleanupReprocessAuditCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604","cleanupBatchId":"019b1022-8a8e-7a86-96e8-3d458ac39603","outboxId":"019b1022-8a8e-7a86-96e8-3d458ac39605"}}',
    ).data).toEqual({ clientRequestId, cleanupBatchId, outboxId });
  });
});
