import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  cleanupReprocessCommandCodec,
  privateObjectGcReprocessAuditCodec,
  publicationCleanupReprocessAuditCodec,
  scriptReviewReportCleanupReprocessAuditCodec,
  uploadExpiryReprocessAuditCodec,
  workshopPrivateObjectCleanupListResponseCodec,
  workshopPublicationCleanupReprocessResponseCodec,
  workshopScriptReviewReportCleanupListResponseCodec,
  workshopScriptReviewReportCleanupReprocessResponseCodec,
  workshopUploadCleanupListResponseCodec,
} from './cleanup';

const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const cleanupBatchId = '019b1022-8a8e-7a86-96e8-3d458ac39603';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39604';
const outboxId = '019b1022-8a8e-7a86-96e8-3d458ac39605';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39606';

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
    expect(scriptReviewReportCleanupReprocessAuditCodec.encode({
      clientRequestId,
      packageRecordId,
      outboxId,
    }).data).toEqual({ clientRequestId, packageRecordId, outboxId });
    expect(uploadExpiryReprocessAuditCodec.safeDecode(
      privateObjectGcReprocessAuditCodec.encode({
        clientRequestId,
        privateObjectId,
        outboxId,
      }),
    ).success).toBe(false);
    expect(scriptReviewReportCleanupReprocessAuditCodec.safeDecode(
      publicationCleanupReprocessAuditCodec.encode({
        clientRequestId,
        cleanupBatchId,
        outboxId,
      }),
    ).success).toBe(false);
  });

  it('keeps a deleted package issue unlabeled and reports its pending reports', () => {
    const item = {
      packageRecordId,
      title: 'Script analysis reports of deleted content',
      packageLabel: null,
      publisherLabel: null,
      state: 'pending' as const,
      plannedAt: '2026-10-30T01:00:00.000Z',
      overdueMilliseconds: 7_200_000,
      latestFailureAt: null,
      failureSummary: null,
      pendingReportCount: 2,
      scheduling: false,
    };
    expect(workshopScriptReviewReportCleanupReprocessResponseCodec.encode({
      result: 'reprocessing_scheduled',
      view: { ...item, outboxId } as typeof item,
    }).data.view).toEqual(item);
    const { title: _title, packageLabel: _packageLabel, publisherLabel: _publisherLabel, ...progress } = item;
    const listed = { ...progress, work: null, publisher: null };
    expect(workshopScriptReviewReportCleanupListResponseCodec.encode({
      items: [listed],
      nextCursor: null,
    }).data.items[0]).toEqual(listed);
    expect(workshopScriptReviewReportCleanupListResponseCodec.safeDecode({
      schemaVersion: 2,
      data: { items: [{ ...listed, pendingReportCount: 0 }], nextCursor: null },
    }).success).toBe(false);
  });

  it('names a listed item\'s work and publisher instead of raw labels', () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const item = {
      uploadIntentId,
      work: { packageRecordId, packageId: `mod:${publisherId}.thunder`, title: '雷劫重制' },
      publisher: { publisherId, displayName: '雷霆工作室', username: 'thunder' },
      state: 'processing',
      plannedAt: '2026-11-11T02:00:00.000Z',
      overdueMilliseconds: 7_200_000,
      scheduling: false,
    };
    expect(workshopUploadCleanupListResponseCodec.encode({ items: [item], nextCursor: null }).data.items[0])
      .toEqual(item);
    expect(workshopUploadCleanupListResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { items: [{ ...item, work: { ...item.work, title: null } }], nextCursor: null },
    }).success).toBe(true);
    expect(workshopUploadCleanupListResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { items: [{ ...item, work: { ...item.work, packageId: 'not a package' } }], nextCursor: null },
    }).success).toBe(false);
  });

  it('does not emit transport identity from an administration list', () => {
    const itemWithTransport = {
      uploadIntentId,
      work: null,
      publisher: null,
      state: 'expired' as const,
      plannedAt: '2026-08-16T01:00:00.000Z',
      overdueMilliseconds: 7_200_000,
      latestFailureAt: '2026-08-16T02:00:00.000Z',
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
    expect(encoded.data.items[0]).not.toHaveProperty('latestFailureAt');
    expect(encoded.data.items[0]).not.toHaveProperty('failureSummary');
    expect(JSON.stringify(encoded)).not.toContain('asset_expiry');
  });

  it('reads unchanged v1 commands and audits with current-only cleanup views', () => {
    // Shipped list bytes named items by an English title and raw labels. Lists are current-only
    // page projections, so they change in place and an open page refreshes.
    expect(workshopUploadCleanupListResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":1,"data":{"items":[{"uploadIntentId":"019b1022-8a8e-7a86-96e8-3d458ac39601","title":"示例 MOD 的资源上传","packageLabel":"mod:publisher.example","publisherLabel":"发布者","state":"expired","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":7200000,"scheduling":true}],"nextCursor":null}}',
    )).success).toBe(false);
    expect(workshopPrivateObjectCleanupListResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":2,"data":{"items":[{"privateObjectId":"019b1022-8a8e-7a86-96e8-3d458ac39602","title":"私有对象清理","packageLabel":null,"publisherLabel":null,"state":"pending_delete","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":0,"scheduling":false,"latestFailureAt":"2026-08-16T02:00:00.000Z","failureSummary":"OBJECT_DELETE_FAILED"}],"nextCursor":null}}',
    )).success).toBe(false);
    expect(decodeFrozenBytes(
      cleanupReprocessCommandCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604"}}',
    )).toEqual({ schemaVersion: 1, data: { clientRequestId } });
    expect(decodeFrozenBytes(
      workshopPublicationCleanupReprocessResponseCodec,
      '{"schemaVersion":2,"data":{"result":"reprocessing_scheduled","view":{"cleanupBatchId":"019b1022-8a8e-7a86-96e8-3d458ac39603","title":"发布清理批次","packageLabel":"mod:publisher.example","publisherLabel":"发布者","state":"planned","plannedAt":"2026-08-16T01:00:00.000Z","overdueMilliseconds":0,"scheduling":true,"latestFailureAt":null,"failureSummary":null}}}',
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

  it('rejects the shipped Script Review cleanup list and reads unchanged audit bytes', () => {
    expect(workshopScriptReviewReportCleanupListResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":2,"data":{"items":[{"packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39606","title":"Script analysis reports of deleted content","packageLabel":null,"publisherLabel":null,"state":"pending","plannedAt":"2026-10-30T01:00:00.000Z","overdueMilliseconds":7200000,"scheduling":false,"latestFailureAt":"2026-10-30T00:30:00.000Z","failureSummary":"REPORT_DELETE_FAILED","pendingReportCount":1}],"nextCursor":{"plannedAt":"2026-10-30T01:00:00.000Z","packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39606"}}}',
    )).success).toBe(false);
    expect(decodeFrozenBytes(
      scriptReviewReportCleanupReprocessAuditCodec,
      '{"schemaVersion":1,"data":{"clientRequestId":"019b1022-8a8e-7a86-96e8-3d458ac39604","packageRecordId":"019b1022-8a8e-7a86-96e8-3d458ac39606","outboxId":"019b1022-8a8e-7a86-96e8-3d458ac39605"}}',
    ).data).toEqual({ clientRequestId, packageRecordId, outboxId });
  });
});
