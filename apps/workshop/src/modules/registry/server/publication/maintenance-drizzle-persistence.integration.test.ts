import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { registrySnapshotPublicationSourceCodec } from '@/modules/registry/domain';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import {
  registryPublicationFailureCodec,
  type RegistryPublicationFence,
} from './persistence';

const IDS = Object.freeze({
  bootstrapRequest: '019b6000-0000-7000-8000-000000000001',
  maintenanceRequest: '019b6000-0000-7000-8000-000000000002',
  staleHeadRequest: '019b6000-0000-7000-8000-000000000003',
  renewalRequest: '019b6000-0000-7000-8000-000000000004',
  indexObject: '019b6000-0000-7000-8000-000000000005',
  snapshot: '019b6000-0000-7000-8000-000000000006',
  bootstrapClaim: '019b6000-0000-7000-8000-000000000007',
  maintenanceClaim: '019b6000-0000-7000-8000-000000000008',
  backlogClaim: '019b6000-0000-7000-8000-000000000009',
});
const INDEX_SHA256 = 'a'.repeat(64);
const INDEX_BYTE_LENGTH = 512;

const cardManifestSource = registrySnapshotPublicationSourceCodec.encode({
  kind: 'card_manifests_changed',
  cardManifests: [],
});
const publicationFailure = registryPublicationFailureCodec.encode({
  code: 'MAINTENANCE_TEST_TERMINAL',
  phase: 'prepare',
  retryable: false,
});

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleRegistryPublicationPersistence();

async function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function publishObject(
  fence: RegistryPublicationFence,
  objectId: string,
): Promise<void> {
  await inTransaction(async (transaction) => {
    const written = await persistence.recordObjectWritten(transaction, {
      fence,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    expect(written.status).toBe('written');
    const verified = await persistence.recordObjectVerified(transaction, {
      fence,
      objectId,
    });
    expect(verified.status).toBe('verified');
  });
}

async function createCurrentHead() {
  await inTransaction((transaction) => persistence.prepareRequest(transaction, {
    requestId: IDS.bootstrapRequest,
    environment: 'preview',
    trustDomain: 'preview',
    idempotencyKey: 'maintenance-cas:bootstrap',
    sourceChangedAt: '2026-07-20T00:00:00.000Z',
    sourceEnvelope: cardManifestSource,
  }));
  const claim = await inTransaction((transaction) => (
    persistence.claimNextRequest(transaction, {
      environment: 'preview',
      trustDomain: 'preview',
      claimScope: 'metadata',
      claimedBy: 'maintenance-cas-test',
      claimToken: IDS.bootstrapClaim,
      leaseSeconds: 60,
    })
  ));
  if (claim.status !== 'claimed') throw new TypeError('Expected bootstrap claim');
  const fence = Object.freeze({
    requestId: IDS.bootstrapRequest,
    claimToken: IDS.bootstrapClaim,
  });
  const plan = await inTransaction((transaction) => (
    persistence.planIndexSnapshot(transaction, {
      fence,
      indexObjectId: IDS.indexObject,
      snapshotId: IDS.snapshot,
      indexSha256: INDEX_SHA256,
      indexByteLength: INDEX_BYTE_LENGTH,
    })
  ));
  await publishObject(fence, plan.indexObject.objectId);
  await inTransaction((transaction) => persistence.recordSnapshotReady(transaction, {
    fence,
    snapshotId: IDS.snapshot,
    descriptorEnvelope: {
      schemaVersion: 1,
      trustDomain: 'preview',
      generation: claim.claim.request.allocatedGeneration,
      createdAt: '2026-07-20T01:00:00.000Z',
      expiresAt: '2026-07-27T01:00:00.000Z',
      contentBaseUrl: 'https://preview.example/',
      indexPath: plan.snapshot.indexPathname,
      indexSha256: INDEX_SHA256,
      indexByteLength: INDEX_BYTE_LENGTH,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'preview-registry-v1',
        value: 'A'.repeat(86),
      },
    },
  }));
  await inTransaction((transaction) => persistence.finalizePostCas(transaction, {
    fence,
    snapshotId: IDS.snapshot,
    currentEtag: 'current-etag-maintenance-cas',
  }));
  const head = await inTransaction((transaction) => (
    persistence.readHead(transaction, 'preview')
  ));
  if (head === null) throw new TypeError('Expected current Registry head');
  return head;
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Registry maintenance prepare serialization', () => {
  it('requires both an empty queue and the exact locked head', async () => {
    const head = await createCurrentHead();
    const maintenanceInput = {
      requestId: IDS.maintenanceRequest,
      environment: 'preview' as const,
      trustDomain: 'preview' as const,
      idempotencyKey: 'maintenance-cas:target-b',
      sourceChangedAt: '2026-07-21T00:00:00.000Z',
      sourceEnvelope: cardManifestSource,
      expectedHeadDescriptorHash: head.descriptorHash,
    };

    await expect(inTransaction((transaction) => (
      persistence.prepareRequest(transaction, maintenanceInput)
    ))).resolves.toMatchObject({
      changed: true,
      request: { requestId: IDS.maintenanceRequest, status: 'pending' },
    });
    await expect(inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      {
        ...maintenanceInput,
        requestId: IDS.staleHeadRequest,
        idempotencyKey: 'maintenance-cas:blocked-behind-target-b',
      },
    ))).rejects.toMatchObject({ code: 'state_conflict' });

    const claim = await inTransaction((transaction) => (
      persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimScope: 'metadata',
        claimedBy: 'maintenance-cas-test',
        claimToken: IDS.maintenanceClaim,
        leaseSeconds: 60,
      })
    ));
    if (claim.status !== 'claimed') throw new TypeError('Expected maintenance claim');
    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: IDS.maintenanceRequest,
      claimToken: IDS.maintenanceClaim,
      failureEnvelope: publicationFailure,
    }));

    await expect(inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      {
        ...maintenanceInput,
        requestId: IDS.staleHeadRequest,
        idempotencyKey: 'maintenance-cas:stale-head',
        expectedHeadDescriptorHash: 'f'.repeat(64),
      },
    ))).rejects.toMatchObject({ code: 'state_conflict' });

    const renewalSource = registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: INDEX_SHA256,
        byteLength: INDEX_BYTE_LENGTH,
      },
    });
    await expect(inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      {
        requestId: IDS.renewalRequest,
        environment: 'preview',
        trustDomain: 'preview',
        idempotencyKey: 'maintenance-cas:renew-current',
        sourceChangedAt: '2026-07-21T00:00:00.000Z',
        sourceEnvelope: renewalSource,
        expectedHeadDescriptorHash: head.descriptorHash,
      },
    ))).resolves.toMatchObject({
      changed: true,
      request: { requestId: IDS.renewalRequest, kind: 'snapshot_renewal' },
    });
  });

  it('renews the exact head ahead of pending mutations without reordering them', async () => {
    const head = await createCurrentHead();
    await inTransaction((transaction) => persistence.prepareRequest(transaction, {
      requestId: IDS.maintenanceRequest,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: 'maintenance-priority:backlog',
      sourceChangedAt: '2026-07-21T00:00:00.000Z',
      sourceEnvelope: cardManifestSource,
    }));
    const renewalSource = registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: INDEX_SHA256,
        byteLength: INDEX_BYTE_LENGTH,
      },
    });
    await expect(inTransaction((transaction) => persistence.prepareRequest(
      transaction,
      {
        requestId: IDS.renewalRequest,
        environment: 'preview',
        trustDomain: 'preview',
        idempotencyKey: 'maintenance-priority:renew-current',
        sourceChangedAt: '2026-07-21T00:00:00.000Z',
        sourceEnvelope: renewalSource,
        expectedHeadDescriptorHash: head.descriptorHash,
      },
    ))).resolves.toMatchObject({
      request: { requestId: IDS.renewalRequest, status: 'pending' },
    });

    await expect(inTransaction((transaction) => (
      persistence.hasQueuedRequests(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
      })
    ))).resolves.toBe(true);
    const renewal = await inTransaction((transaction) => (
      persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimScope: 'renewal',
        expectedRequestId: IDS.renewalRequest,
        claimedBy: 'registry-descriptor-renewer',
        claimToken: IDS.maintenanceClaim,
        leaseSeconds: 60,
      })
    ));
    expect(renewal).toMatchObject({
      status: 'claimed',
      claim: {
        request: {
          requestId: IDS.renewalRequest,
          kind: 'snapshot_renewal',
        },
      },
    });
    await expect(inTransaction((transaction) => (
      persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimScope: 'metadata',
        claimedBy: 'registry-metadata-drainer',
        claimToken: IDS.backlogClaim,
        leaseSeconds: 60,
      })
    ))).resolves.toMatchObject({
      status: 'busy',
      requestId: IDS.renewalRequest,
    });

    await inTransaction((transaction) => persistence.recordPreCasFailure(transaction, {
      requestId: IDS.renewalRequest,
      claimToken: IDS.maintenanceClaim,
      failureEnvelope: publicationFailure,
    }));
    await expect(inTransaction((transaction) => (
      persistence.claimNextRequest(transaction, {
        environment: 'preview',
        trustDomain: 'preview',
        claimScope: 'metadata',
        claimedBy: 'registry-metadata-drainer',
        claimToken: IDS.backlogClaim,
        leaseSeconds: 60,
      })
    ))).resolves.toMatchObject({
      status: 'claimed',
      claim: { request: { requestId: IDS.maintenanceRequest } },
    });
  });
});
