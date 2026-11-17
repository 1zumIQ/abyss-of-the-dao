import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';

import { createWorkshopImageAttachmentOperations } from './attachment-operations';
import { createWorkshopImageUploadOperations } from './upload-operations';

const actor: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'asset-request-test-transaction' });
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f04';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37f05';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f06';
const expiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37f07';
const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37f08';
const createdAt = new Date('2026-08-13T12:00:00.000Z');
const uploadDeadlineAt = new Date('2026-08-13T12:03:00.000Z');
const request = new Request('https://daoyuan.example/workshop/api/assets/upload-intents', {
  method: 'POST',
});
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

function requestIdentity(
  events: string[],
  mutationActor: WorkshopActor = actor,
): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => mutationActor),
    async withMutationActor(_request, mutation) {
      const decision = await mutation(mutationActor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      events.push('committed');
      return {
        actor: mutationActor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
    async withExistingActor() {
      throw new Error('Unexpected existing-actor read');
    },
  };
}

describe('Workshop image asset request cleanup handoffs', () => {
  it('rejects an inactive actor before image persistence or cleanup handoff', async () => {
    const events: string[] = [];
    const beginUpload = vi.fn();
    const deferCleanupOutbox = vi.fn();
    const operations = createWorkshopImageUploadOperations({
      persistence: { beginUpload },
      requestIdentity: requestIdentity(events, { ...actor, status: 'banned' }),
      environment: 'preview',
      deferCleanupOutbox,
    });

    await expect(operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment)).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(beginUpload).not.toHaveBeenCalled();
    expect(deferCleanupOutbox).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('commits the three-minute reservation before deferring its exact expiry handoff', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const beginUpload = vi.fn(async (_transaction, record) => {
      events.push('mutated');
      return {
        ok: true as const,
        value: {
          intent: {
            uploadIntentId: record.uploadIntentId,
            privateObjectId: record.privateObjectId,
            ownerProfileId: record.actor.profileId,
            packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37f09',
            draftId: record.draftId,
            environment: record.environment,
            declaredByteLength: record.declaredByteLength,
            declaredMediaType: record.declaredMediaType,
            reservedBytes: record.reservedBytes,
            uploadDeadlineAt: record.uploadDeadlineAt,
          },
          expiryOutboxId,
        },
      };
    });
    const generatedIds = [uploadIntentId, privateObjectId, expiryOutboxId];
    const operations = createWorkshopImageUploadOperations({
      persistence: { beginUpload },
      requestIdentity: requestIdentity(events),
      environment: 'preview',
      generateId: () => generatedIds.shift()!,
      now: () => createdAt,
      deferCleanupOutbox,
    });

    const response = await operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment);

    expect(beginUpload).toHaveBeenCalledWith(transaction, expect.objectContaining({
      actor,
      declaredByteLength: 128,
      declaredMediaType: 'image/png',
      reservedBytes: 128 + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      createdAt,
      uploadDeadlineAt,
      expiryOutboxId,
    }));
    expect(response).toEqual({
      schemaVersion: 1,
      data: {
        uploadIntentId,
        status: 'reserved',
        uploadDeadlineAt: uploadDeadlineAt.toISOString(),
        maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });
    expect(response).not.toHaveProperty('expiryOutboxId');
    expect(events).toEqual([
      'mutated',
      'committed',
      `deferred:${expiryOutboxId}`,
    ]);
  });

  it('defers replacement GC after commit and strips the server-only handoff ID', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const attachImage = vi.fn(async () => {
      events.push('mutated');
      return {
        ok: true as const,
        value: {
          attachment: { draftId, assetId, revision: 2 },
          gcOutboxId,
        },
      };
    });
    const operations = createWorkshopImageAttachmentOperations({
      persistence: {
        cancelUpload: vi.fn(),
        attachImage,
      },
      requestIdentity: requestIdentity(events),
      environment: 'preview',
      generateId: () => gcOutboxId,
      deferCleanupOutbox,
    });

    const response = await operations.attachImage(request, {
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 1,
        operation: { kind: 'replace', assetId },
      },
    }, environment);

    expect(response).toEqual({
      schemaVersion: 1,
      data: { draftId, assetId, revision: 2, status: 'attached' },
    });
    expect(response).not.toHaveProperty('gcOutboxId');
    expect(events).toEqual(['mutated', 'committed', `deferred:${gcOutboxId}`]);
  });

  it('commits cancellation settlement before deferring canonical GC', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const cancelUpload = vi.fn(async () => {
      events.push('mutated');
      return {
        ok: true as const,
        value: { uploadIntentId, gcOutboxId },
      };
    });
    const operations = createWorkshopImageAttachmentOperations({
      persistence: { cancelUpload, attachImage: vi.fn() },
      requestIdentity: requestIdentity(events),
      environment: 'preview',
      generateId: () => gcOutboxId,
      now: () => createdAt,
      deferCleanupOutbox,
    });

    const response = await operations.cancelUpload(request, {
      schemaVersion: 1,
      data: { uploadIntentId },
    }, environment);

    expect(cancelUpload).toHaveBeenCalledWith(transaction, {
      actor,
      environment: 'preview',
      uploadIntentId,
      cancelledAt: createdAt,
      gcOutboxId,
    });
    expect(response).toEqual({
      schemaVersion: 1,
      data: { uploadIntentId, status: 'expired' },
    });
    expect(response).not.toHaveProperty('gcOutboxId');
    expect(events).toEqual(['mutated', 'committed', `deferred:${gcOutboxId}`]);
  });
});
