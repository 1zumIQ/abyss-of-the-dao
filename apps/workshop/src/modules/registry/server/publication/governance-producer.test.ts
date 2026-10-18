import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it, vi } from 'vitest';

import {
  registrySnapshotPublicationSourceCodec,
  type RegistryPackageWithdrawnMutationV2,
} from '@/modules/registry/domain';

import {
  createRegistryAvailabilityGovernanceProducer,
  type RegistryAvailabilityAuthorityPersistence,
  type RegistryPackageAvailabilityTarget,
} from './governance-producer';
import {
  registryPublicationFailureCodec,
  type RegistryPublicationPersistence,
  type RegistryPublicationRequestRead,
} from './persistence';

const PACKAGE_RECORD_ID = '018f0000-0000-7000-8000-000000000001';
const INITIAL_REQUEST_ID = '018f0000-0000-7000-8000-000000000010';
const SECOND_REQUEST_ID = '018f0000-0000-7000-8000-000000000011';
const PREPARED_REQUEST_ID = '018f0000-0000-7000-8000-000000000012';
const PACKAGE_ID = 'dlc:daoyuan.governance_fixture';
const UPDATED_AT = '2026-07-21T03:04:05.006Z';
const PREVIOUS_UPDATED_AT = '2026-07-20T03:04:05.006Z';

type Transaction = Readonly<{ id: number }>;

function sha256Canonical(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function unexpected(): never {
  throw new Error('Unexpected governance producer operation');
}

function packageTarget(
  availabilityRevision = 3,
  availabilityUpdatedAt = UPDATED_AT,
): RegistryPackageAvailabilityTarget {
  const source: RegistryPackageWithdrawnMutationV2 = {
    kind: 'package_withdrawn',
    packageRecordId: PACKAGE_RECORD_ID,
    availabilityRevision,
    availabilityUpdatedAt,
    package: {
      packageId: PACKAGE_ID,
      availability: 'withdrawn',
      releases: [{
        version: '1.0.0',
        artifact: { sha256: 'a'.repeat(64) },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
      }],
    },
  };
  return Object.freeze({
    sourceChangedAt: availabilityUpdatedAt,
    source,
  });
}

function requestFixture(input: Readonly<{
  requestId: string;
  idempotencyKey: string;
  target: RegistryPackageAvailabilityTarget;
  status: 'pending' | 'failed' | 'succeeded';
  retryable?: boolean;
  sourceEnvelope?: unknown;
}>): RegistryPublicationRequestRead {
  const sourceEnvelope = input.sourceEnvelope
    ?? registrySnapshotPublicationSourceCodec.encode(input.target.source);
  const decoded = registrySnapshotPublicationSourceCodec.decode(sourceEnvelope);
  const failureEnvelope = input.status === 'failed'
    ? registryPublicationFailureCodec.encode({
        code: 'GOVERNANCE_TEST_FAILURE',
        phase: 'compose',
        retryable: input.retryable ?? true,
      })
    : null;

  return Object.freeze({
    requestId: input.requestId,
    environment: 'preview',
    trustDomain: 'preview',
    kind: input.target.source.kind,
    idempotencyKey: input.idempotencyKey,
    packageRecordId: PACKAGE_RECORD_ID,
    releaseId: null,
    releasePublicationId: null,
    plannedReleaseId: null,
    sourceAvailabilityRevision: input.target.source.availabilityRevision,
    sourceChangedAt: input.target.sourceChangedAt,
    sourceEnvelope,
    source: decoded.data,
    sourceHash: sha256Canonical(sourceEnvelope),
    queueOrdinal: '1',
    status: input.status,
    allocatedGeneration: input.status === 'succeeded' ? '1' : null,
    attemptCount: input.status === 'pending' ? 0 : 1,
    claimToken: null,
    claimedBy: null,
    leaseExpiresAt: null,
    failure: failureEnvelope === null
      ? null
      : Object.freeze({
          envelope: failureEnvelope,
          data: failureEnvelope.data,
          hash: sha256Canonical(failureEnvelope),
        }),
    completedAt: input.status === 'succeeded' ? UPDATED_AT : null,
    createdAt: input.target.sourceChangedAt,
    updatedAt: UPDATED_AT,
  });
}

function targetIdempotencyKey(
  target: RegistryPackageAvailabilityTarget,
  incarnation: string,
): string {
  const envelope = registrySnapshotPublicationSourceCodec.encode(target.source);
  return [
    'availability:package',
    PACKAGE_RECORD_ID,
    `revision:${target.source.availabilityRevision}`,
    `target:${sha256Canonical(envelope)}`,
    `retry:${incarnation}`,
  ].join(':');
}

function createHarness(input: Readonly<{
  target: RegistryPackageAvailabilityTarget;
  readExisting?: (
    idempotencyKey: string,
  ) => RegistryPublicationRequestRead | null;
}>) {
  const readCurrentPackageAvailabilityTarget = vi.fn<
    RegistryAvailabilityAuthorityPersistence<Transaction>[
      'readCurrentPackageAvailabilityTarget'
    ]
  >(async () => input.target);
  const authority: RegistryAvailabilityAuthorityPersistence<Transaction> = {
    lockPackageWithdrawalReservation: async () => unexpected(),
    readCurrentPackageAvailabilityTarget,
    readCurrentReleasePackageAuthorityBase: async () => unexpected(),
    readCurrentReleaseAvailabilityTarget: async () => unexpected(),
    readCurrentPublisherProfileTarget: async () => unexpected(),
  };
  const readRequestByIdempotencyKey = vi.fn<
    RegistryPublicationPersistence<Transaction>['readRequestByIdempotencyKey']
  >(async (_transaction, address) => (
    input.readExisting?.(address.idempotencyKey) ?? null
  ));
  const prepareRequest = vi.fn<
    RegistryPublicationPersistence<Transaction>['prepareRequest']
  >(async (_transaction, preparation) => ({
    changed: true,
    request: requestFixture({
      requestId: preparation.requestId,
      idempotencyKey: preparation.idempotencyKey,
      target: input.target,
      status: 'pending',
      sourceEnvelope: preparation.sourceEnvelope,
    }),
    releaseDocumentObject: null,
  }));
  const publication = {
    readRequestByIdempotencyKey,
    prepareRequest,
  } as unknown as RegistryPublicationPersistence<Transaction>;
  const generateId = vi.fn(() => PREPARED_REQUEST_ID);
  const producer = createRegistryAvailabilityGovernanceProducer({
    environment: 'preview',
    authority,
    publication,
    generateId,
  });

  return {
    generateId,
    prepareRequest,
    producer,
    readCurrentPackageAvailabilityTarget,
    readRequestByIdempotencyKey,
  };
}

describe('Registry availability governance producer', () => {
  it('prepares the complete target read from current package authority', async () => {
    const target = packageTarget();
    const harness = createHarness({ target });
    const transaction = { id: 1 } as const;

    await expect(harness.producer.prepareCurrentPackageAvailability(
      transaction,
      PACKAGE_RECORD_ID,
    )).resolves.toEqual({
      requestId: PREPARED_REQUEST_ID,
      kind: 'package_withdrawn',
      status: 'pending',
    });

    expect(harness.readCurrentPackageAvailabilityTarget).toHaveBeenCalledWith(
      transaction,
      PACKAGE_RECORD_ID,
    );
    expect(harness.prepareRequest).toHaveBeenCalledWith(transaction, {
      requestId: PREPARED_REQUEST_ID,
      environment: 'preview',
      trustDomain: 'preview',
      idempotencyKey: targetIdempotencyKey(target, 'initial'),
      sourceChangedAt: UPDATED_AT,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode(target.source),
      packageRecordId: PACKAGE_RECORD_ID,
    });
  });

  it('replays an exact succeeded request without preparing a duplicate', async () => {
    const target = packageTarget();
    const idempotencyKey = targetIdempotencyKey(target, 'initial');
    const existing = requestFixture({
      requestId: INITIAL_REQUEST_ID,
      idempotencyKey,
      target,
      status: 'succeeded',
    });
    const harness = createHarness({
      target,
      readExisting: (candidate) => candidate === idempotencyKey ? existing : null,
    });

    await expect(harness.producer.prepareCurrentPackageAvailability(
      { id: 1 },
      PACKAGE_RECORD_ID,
    )).resolves.toEqual({
      requestId: INITIAL_REQUEST_ID,
      kind: 'package_withdrawn',
      status: 'succeeded',
    });
    expect(harness.prepareRequest).not.toHaveBeenCalled();
    expect(harness.generateId).not.toHaveBeenCalled();
  });

  it('chains retryable failed request incarnations by durable request ID', async () => {
    const target = packageTarget();
    const initialKey = targetIdempotencyKey(target, 'initial');
    const secondKey = targetIdempotencyKey(target, INITIAL_REQUEST_ID);
    const failedRequests = new Map([
      [initialKey, requestFixture({
        requestId: INITIAL_REQUEST_ID,
        idempotencyKey: initialKey,
        target,
        status: 'failed',
      })],
      [secondKey, requestFixture({
        requestId: SECOND_REQUEST_ID,
        idempotencyKey: secondKey,
        target,
        status: 'failed',
      })],
    ]);
    const harness = createHarness({
      target,
      readExisting: (idempotencyKey) => failedRequests.get(idempotencyKey) ?? null,
    });

    await expect(harness.producer.prepareCurrentPackageAvailability(
      { id: 1 },
      PACKAGE_RECORD_ID,
    )).resolves.toMatchObject({ requestId: PREPARED_REQUEST_ID });
    expect(harness.readRequestByIdempotencyKey).toHaveBeenCalledTimes(3);
    expect(harness.prepareRequest).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({
        idempotencyKey: targetIdempotencyKey(target, SECOND_REQUEST_ID),
      }),
    );
  });

  it('fails closed when the current target has a permanent failure', async () => {
    const target = packageTarget();
    const idempotencyKey = targetIdempotencyKey(target, 'initial');
    const existing = requestFixture({
      requestId: INITIAL_REQUEST_ID,
      idempotencyKey,
      target,
      status: 'failed',
      retryable: false,
    });
    const harness = createHarness({
      target,
      readExisting: (candidate) => candidate === idempotencyKey ? existing : null,
    });

    await expect(harness.producer.prepareCurrentPackageAvailability(
      { id: 1 },
      PACKAGE_RECORD_ID,
    )).rejects.toMatchObject({ reason: 'request_failed_permanently' });
    expect(harness.prepareRequest).not.toHaveBeenCalled();
  });

  it('does not replay a failed request from a stale availability revision', async () => {
    const staleTarget = packageTarget(1, PREVIOUS_UPDATED_AT);
    const currentTarget = packageTarget(3, UPDATED_AT);
    const staleKey = targetIdempotencyKey(staleTarget, 'initial');
    const storedRequests = new Map([[staleKey, requestFixture({
      requestId: INITIAL_REQUEST_ID,
      idempotencyKey: staleKey,
      target: staleTarget,
      status: 'failed',
    })]]);
    const harness = createHarness({
      target: currentTarget,
      readExisting: (idempotencyKey) => storedRequests.get(idempotencyKey) ?? null,
    });

    await expect(harness.producer.prepareCurrentPackageAvailability(
      { id: 1 },
      PACKAGE_RECORD_ID,
    )).resolves.toMatchObject({ requestId: PREPARED_REQUEST_ID });
    expect(harness.readRequestByIdempotencyKey).toHaveBeenCalledOnce();
    expect(harness.readRequestByIdempotencyKey).toHaveBeenCalledWith(
      { id: 1 },
      {
        environment: 'preview',
        idempotencyKey: targetIdempotencyKey(currentTarget, 'initial'),
      },
    );
    expect(harness.prepareRequest).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({
        idempotencyKey: targetIdempotencyKey(currentTarget, 'initial'),
      }),
    );
  });
});
