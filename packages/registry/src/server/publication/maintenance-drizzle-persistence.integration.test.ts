import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';

const IDS = Object.freeze({
  bootstrapRequest: '019b6000-0000-7000-8000-000000000001',
  maintenanceRequest: '019b6000-0000-7000-8000-000000000002',
  staleHeadRequest: '019b6000-0000-7000-8000-000000000003',
  renewalRequest: '019b6000-0000-7000-8000-000000000004',
  indexObject: '019b6000-0000-7000-8000-000000000005',
  snapshot: '019b6000-0000-7000-8000-000000000006',
});
const INDEX_SHA256 = 'a'.repeat(64);
const INDEX_BYTE_LENGTH = 512;

const cardManifestSource = registrySnapshotPublicationSourceCodec.encode({
  kind: 'card_manifests_changed',
  cardManifests: [],
});
let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleRegistryPublicationPersistence();

async function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function publishObject(
  requestId: string,
  objectId: string,
): Promise<void> {
  await inTransaction(async (transaction) => {
    const written = await persistence.recordObjectWritten(transaction, {
      requestId,
      objectId,
      url: `https://preview.example/${objectId}.json`,
      etag: `etag-${objectId}`,
    });
    expect(written.status).toBe('written');
    const verified = await persistence.recordObjectVerified(transaction, {
      requestId,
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
  const requestId = IDS.bootstrapRequest;
  const started = await inTransaction(transaction => persistence.startRequest(transaction, requestId));
  if (started?.allocatedGeneration == null) throw new TypeError('Expected a started Registry request');
  const plan = await inTransaction((transaction) => (
    persistence.planIndexSnapshot(transaction, {
      requestId,
      indexObjectId: IDS.indexObject,
      snapshotId: IDS.snapshot,
      indexSha256: INDEX_SHA256,
      indexByteLength: INDEX_BYTE_LENGTH,
    })
  ));
  await publishObject(requestId, plan.indexObject.objectId);
  await inTransaction((transaction) => persistence.recordSnapshotReady(transaction, {
    requestId,
    snapshotId: IDS.snapshot,
    descriptorEnvelope: {
      schemaVersion: 1,
      trustDomain: 'preview',
      generation: started.allocatedGeneration,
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
    requestId,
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
  it('requires the exact locked head even with other pending requests', async () => {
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
    await expect(inTransaction(transaction => persistence.prepareRequest(transaction, maintenanceInput)))
      .resolves.toMatchObject({ request: { status: 'pending' } });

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

});
