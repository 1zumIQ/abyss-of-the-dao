import { createHash, generateKeyPairSync } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type { WorkshopPublicationPersistence } from '@daoyuan/publication/server';
import {
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server';
import { registrySnapshotPublicationSourceCodec } from '@/modules/registry/domain';
import type { WorkshopBlobPlatformPort, WorkshopRegistryCurrentPointerStorePort } from '@daoyuan/blob/workshop';

import {
  registryPublicationFailureCodec,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
} from './persistence';
import { createWorkshopRegistryPublicationService } from './service';

const FAILED_ID = '018f4000-0000-7000-8000-000000000001';
const RETRY_ID = '018f4000-0000-7000-8000-000000000002';
const SOURCE_CHANGED_AT = '2026-07-21T03:04:05.006Z';
type Transaction = Readonly<{ id: number }>;

function unexpected(): never {
  throw new Error('Unexpected maintenance port operation');
}

function sourceEnvelope() {
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'card_manifests_changed',
    cardManifests: [],
  });
}

function requestFixture(input: Readonly<{
  requestId: string;
  idempotencyKey: string;
  status: 'pending' | 'failed';
  retryable?: boolean;
}>): RegistryPublicationRequestRead {
  const envelope = sourceEnvelope();
  const failureEnvelope = input.status === 'failed'
    ? registryPublicationFailureCodec.encode({
        code: 'MAINTENANCE_TEST_FAILURE',
        phase: 'compose',
        retryable: input.retryable ?? true,
      })
    : null;
  return {
    requestId: input.requestId,
    environment: 'preview',
    trustDomain: 'preview',
    kind: 'card_manifests_changed',
    idempotencyKey: input.idempotencyKey,
    packageRecordId: null,
    releaseId: null,
    releasePublicationId: null,
    plannedReleaseId: null,
    sourceAvailabilityRevision: null,
    sourceChangedAt: SOURCE_CHANGED_AT,
    sourceEnvelope: envelope,
    source: envelope.data,
    sourceHash: createHash('sha256')
      .update(requireCanonicalJson(envelope), 'utf8')
      .digest('hex'),
    queueOrdinal: '1',
    status: input.status,
    allocatedGeneration: null,
    attemptCount: input.status === 'failed' ? 1 : 0,
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    failure: failureEnvelope === null
      ? null
      : {
          envelope: failureEnvelope,
          data: failureEnvelope.data,
          hash: createHash('sha256')
            .update(requireCanonicalJson(failureEnvelope), 'utf8')
            .digest('hex'),
        },
    completedAt: null,
    createdAt: SOURCE_CHANGED_AT,
    updatedAt: SOURCE_CHANGED_AT,
  };
}

function createService(input: Readonly<{
  requests: Map<string, RegistryPublicationRequestRead>;
  prepareRequest: RegistryPublicationPersistence<Transaction>['prepareRequest'];
}>) {
  const keyPair = generateKeyPairSync('ed25519');
  const signingKey = Object.freeze({
    trustDomain: 'preview' as const,
    keyId: 'preview-registry-v1',
    privateKey: keyPair.privateKey,
  });
  const signingKeys: DymodSigningKeyring = Object.freeze({
    trustDomain: 'preview',
    activeKeyId: signingKey.keyId,
    keyIds: [signingKey.keyId],
    getActiveSigningKey: () => signingKey,
    getSigningKey: (keyId) => keyId === signingKey.keyId ? signingKey : undefined,
    requireSigningKey: (keyId) => {
      if (keyId === signingKey.keyId) return signingKey;
      return unexpected();
    },
  });
  const trustedPublicKeys: DymodTrustedPublicKeyRegistry = Object.freeze({
    trustDomain: 'preview',
    keyIds: [signingKey.keyId],
    getPublicKey: (keyId) => keyId === signingKey.keyId
      ? keyPair.publicKey
      : undefined,
  });
  const registryPersistence = new Proxy({
    readRequestByIdempotencyKey: async (
      _transaction: Transaction,
      address: Readonly<{ idempotencyKey: string }>,
    ) => input.requests.get(address.idempotencyKey) ?? null,
    prepareRequest: input.prepareRequest,
  }, { get: (target, property) => Reflect.get(target, property) ?? unexpected }) as unknown as (
    RegistryPublicationPersistence<Transaction>
  );

  return createWorkshopRegistryPublicationService({
    registryPersistence,
    publicationPersistence: new Proxy({}, { get: () => unexpected }) as (
      WorkshopPublicationPersistence<Transaction>
    ),
    runTransaction: (operation) => operation({ id: 1 }),
    blobPlatform: new Proxy({ environment: 'preview' }, { get: (target, property) => (
      Reflect.get(target, property) ?? unexpected
    ) }) as WorkshopBlobPlatformPort,
    currentPointerStore: new Proxy({}, { get: () => unexpected }) as (
      WorkshopRegistryCurrentPointerStorePort
    ),
    signingKeys,
    trustedPublicKeys,
    contentBaseUrl: 'https://workshop-content.example/',
    publicationBusiness: workshopRegistryPublicationBusinessPort,
    loadCardManifests: async () => [],
    generateId: () => RETRY_ID,
  });
}

describe('Registry maintenance durable request preparation', () => {
  it('replays a pending response-loss request without creating a duplicate', async () => {
    const prefix = `maintenance:card-manifests:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const initialKey = `${prefix}:retry:initial`;
    const pending = requestFixture({
      requestId: FAILED_ID,
      idempotencyKey: initialKey,
      status: 'pending',
    });
    const prepareRequest = vi.fn<RegistryPublicationPersistence<Transaction>['prepareRequest']>();
    const service = createService({
      requests: new Map([[initialKey, pending]]),
      prepareRequest,
    });

    await expect(service.prepareMaintenanceRequest({
      idempotencyPrefix: prefix,
      sourceChangedAt: SOURCE_CHANGED_AT,
      sourceEnvelope: sourceEnvelope(),
      expectedHeadDescriptorHash: 'a'.repeat(64),
    })).resolves.toEqual({
      requestId: FAILED_ID,
      kind: 'card_manifests_changed',
      status: 'pending',
    });
    expect(prepareRequest).not.toHaveBeenCalled();
  });

  it('derives the next stable retry incarnation from terminal failed history', async () => {
    const prefix = `maintenance:card-manifests:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const initialKey = `${prefix}:retry:initial`;
    const failed = requestFixture({
      requestId: FAILED_ID,
      idempotencyKey: initialKey,
      status: 'failed',
    });
    const prepareRequest = vi.fn<RegistryPublicationPersistence<Transaction>['prepareRequest']>(
      async (_transaction, preparation) => ({
        changed: true,
        request: requestFixture({
          requestId: preparation.requestId,
          idempotencyKey: preparation.idempotencyKey,
          status: 'pending',
        }),
        releaseDocumentObject: null,
      }),
    );
    const service = createService({
      requests: new Map([[initialKey, failed]]),
      prepareRequest,
    });

    await expect(service.prepareMaintenanceRequest({
      idempotencyPrefix: prefix,
      sourceChangedAt: SOURCE_CHANGED_AT,
      sourceEnvelope: sourceEnvelope(),
      expectedHeadDescriptorHash: 'a'.repeat(64),
    })).resolves.toMatchObject({ requestId: RETRY_ID, status: 'pending' });
    expect(prepareRequest).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({
        idempotencyKey: `${prefix}:retry:${FAILED_ID}`,
        expectedHeadDescriptorHash: 'a'.repeat(64),
      }),
    );
  });

  it('stops a non-retryable terminal lineage instead of growing it forever', async () => {
    const prefix = `maintenance:card-manifests:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const initialKey = `${prefix}:retry:initial`;
    const failed = requestFixture({
      requestId: FAILED_ID,
      idempotencyKey: initialKey,
      status: 'failed',
      retryable: false,
    });
    const prepareRequest = vi.fn<RegistryPublicationPersistence<Transaction>['prepareRequest']>();
    const service = createService({
      requests: new Map([[initialKey, failed]]),
      prepareRequest,
    });

    await expect(service.prepareMaintenanceRequest({
      idempotencyPrefix: prefix,
      sourceChangedAt: SOURCE_CHANGED_AT,
      sourceEnvelope: sourceEnvelope(),
      expectedHeadDescriptorHash: 'a'.repeat(64),
    })).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_TERMINAL_FAILURE',
      retryable: false,
    });
    expect(prepareRequest).not.toHaveBeenCalled();
  });

  it('stops a non-retryable failed replay returned by the atomic prepare', async () => {
    const prefix = `maintenance:card-manifests:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const prepareRequest = vi.fn<RegistryPublicationPersistence<Transaction>['prepareRequest']>(
      async (_transaction, preparation) => ({
        changed: false,
        request: requestFixture({
          requestId: FAILED_ID,
          idempotencyKey: preparation.idempotencyKey,
          status: 'failed',
          retryable: false,
        }),
        releaseDocumentObject: null,
      }),
    );
    const service = createService({ requests: new Map(), prepareRequest });

    await expect(service.prepareMaintenanceRequest({
      idempotencyPrefix: prefix,
      sourceChangedAt: SOURCE_CHANGED_AT,
      sourceEnvelope: sourceEnvelope(),
      expectedHeadDescriptorHash: 'a'.repeat(64),
    })).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_TERMINAL_FAILURE',
      retryable: false,
    });
    expect(prepareRequest).toHaveBeenCalledOnce();
  });
});
