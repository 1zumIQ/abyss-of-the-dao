import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { describe, expect, it, vi } from 'vitest';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type { WorkshopPublicationPersistence } from '@daoyuan/publication/server';
import {
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain';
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
  sourceEnvelope?: unknown;
}>): RegistryPublicationRequestRead {
  const envelope = input.sourceEnvelope ?? sourceEnvelope();
  const source = registrySnapshotPublicationSourceCodec.decode(envelope).data;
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
    kind: source.kind,
    idempotencyKey: input.idempotencyKey,
    packageRecordId: null,
    releaseId: null,
    releasePublicationId: null,
    plannedReleaseId: null,
    sourceAvailabilityRevision: null,
    sourceChangedAt: SOURCE_CHANGED_AT,
    sourceEnvelope: envelope,
    source,
    sourceHash: canonicalJsonSha256(envelope),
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
          hash: canonicalJsonSha256(failureEnvelope),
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
  const signingKeys: DymodSigningKeyring = {
    trustDomain: 'preview',
    activeKeyId: 'preview-registry-v1',
    keyIds: ['preview-registry-v1'],
    getActiveSigningKey: unexpected,
    getSigningKey: unexpected,
    requireSigningKey: unexpected,
  };
  const trustedPublicKeys: DymodTrustedPublicKeyRegistry = {
    trustDomain: 'preview',
    keyIds: ['preview-registry-v1'],
    getPublicKey: unexpected,
  };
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
  it.each([3, 4])('reuses a matching v%i renewal and rejects changed facts', async (schemaVersion) => {
    const prefix = `maintenance:snapshot-renewal:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const initialKey = `${prefix}:retry:initial`;
    const source = {
      kind: 'snapshot_renewal' as const,
      indexIdentity: { sha256: 'b'.repeat(64), byteLength: 512 },
    };
    const pending = requestFixture({
      requestId: FAILED_ID,
      idempotencyKey: initialKey,
      status: 'pending',
      sourceEnvelope: { schemaVersion, data: source },
    });
    const service = createService({
      requests: new Map([[initialKey, pending]]),
      prepareRequest: unexpected,
    });

    const input = {
      idempotencyPrefix: prefix,
      sourceChangedAt: SOURCE_CHANGED_AT,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode(source),
      expectedHeadDescriptorHash: 'a'.repeat(64),
    };
    await expect(service.prepareMaintenanceRequest(input)).resolves.toEqual({
      requestId: FAILED_ID,
      kind: 'snapshot_renewal',
      status: 'pending',
    });
    await expect(service.prepareMaintenanceRequest({
      ...input,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
        ...source,
        indexIdentity: { ...source.indexIdentity, sha256: 'c'.repeat(64) },
      }),
    })).rejects.toMatchObject({ code: 'REGISTRY_MAINTENANCE_REQUEST_DIVERGED' });
  });

  it.each([3, 4])('derives the next stable retry incarnation from failed v%i history', async (schemaVersion) => {
    const prefix = `maintenance:card-manifests:base:${'a'.repeat(64)}:target:${'b'.repeat(64)}`;
    const initialKey = `${prefix}:retry:initial`;
    const failed = requestFixture({
      requestId: FAILED_ID,
      idempotencyKey: initialKey,
      status: 'failed',
      sourceEnvelope: { schemaVersion, data: { kind: 'card_manifests_changed', cardManifests: [] } },
    });
    const prepareRequest = vi.fn<RegistryPublicationPersistence<Transaction>['prepareRequest']>(
      async (_transaction, preparation) => ({
        changed: true,
        request: requestFixture({
          requestId: preparation.requestId,
          idempotencyKey: preparation.idempotencyKey,
          status: 'pending',
          sourceEnvelope: preparation.sourceEnvelope,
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
      sourceEnvelope: failed.sourceEnvelope,
      expectedHeadDescriptorHash: 'a'.repeat(64),
    })).resolves.toMatchObject({ requestId: RETRY_ID, status: 'pending' });
    expect(prepareRequest).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({
        idempotencyKey: `${prefix}:retry:${FAILED_ID}`,
        expectedHeadDescriptorHash: 'a'.repeat(64),
        sourceEnvelope: sourceEnvelope(),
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
    const service = createService({
      requests: new Map([[initialKey, failed]]),
      prepareRequest: unexpected,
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
