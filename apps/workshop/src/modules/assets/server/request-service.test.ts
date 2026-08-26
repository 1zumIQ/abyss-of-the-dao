import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_RAW_IMAGE_MAX_BYTES } from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type {
  ServerOwnedBlobPathname,
  WorkshopPrivateBlobStorePort,
} from '@/platform/blob';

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
const uploadCallbackUrl =
  'https://daoyuan.example/workshop/api/internal/blob/upload-completed';
const request = new Request('https://daoyuan.example/workshop/api/assets/upload-intents', {
  method: 'POST',
});
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

function requestIdentity(events: string[]): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      events.push('committed');
      return {
        actor,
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

function privateStoreWith(
  issueUploadGrant: WorkshopPrivateBlobStorePort['issueUploadGrant'] = async () => {
    throw new Error('Unexpected upload grant');
  },
): WorkshopPrivateBlobStorePort {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected private Blob operation');
  };
  return {
    access: 'private',
    get: unused,
    head: unused,
    put: unused,
    delete: unused,
    issueUploadGrant,
    handleUpload: unused,
  };
}

describe('Workshop image asset request cleanup handoffs', () => {
  it('defers the exact reserved-upload handoff after commit without changing its grant', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const beginUpload = vi.fn(async (_transaction, record) => {
      events.push('mutated');
      const pathname = record.quarantinePathname as ServerOwnedBlobPathname;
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
            quarantinePathname: pathname,
            declaredByteLength: record.declaredByteLength,
            reservedBytes: record.reservedBytes,
            uploadTokenExpiresAt: record.uploadTokenExpiresAt,
            expiresAt: record.expiresAt,
          },
          expiryOutboxId,
        },
      };
    });
    const issueUploadGrant = vi.fn(async () => {
      events.push('grant-issued');
      return { type: 'blob.generate-client-token' as const, clientToken: 'opaque-client-token' };
    });
    const generatedIds = [uploadIntentId, privateObjectId, expiryOutboxId];
    const operations = createWorkshopImageUploadOperations({
      persistence: {
        beginUpload,
        authorizeUpload: vi.fn(),
        getUploadCallbackDescriptor: vi.fn(),
        recordUploadCallback: vi.fn(),
      },
      requestIdentity: requestIdentity(events),
      privateStore: privateStoreWith(issueUploadGrant),
      environment: 'preview',
      uploadCallbackUrl,
      runTransaction: operation => operation(transaction),
      generateId: () => generatedIds.shift()!,
      now: () => new Date('2026-08-13T12:00:00.000Z'),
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

    expect(response.data).toMatchObject({
      uploadIntentId,
      maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      uploadGrant: 'opaque-client-token',
    });
    expect(response).not.toHaveProperty('expiryOutboxId');
    expect(events).toEqual([
      'grant-issued',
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
});
