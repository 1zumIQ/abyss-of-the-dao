import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  actor,
  closePublicationDatabase,
  createStepService,
  expirePublicationLeases,
  ids,
  initialPublicationAddress,
  inTransaction,
  openPublicationDatabase,
  readPublicationOperations,
  readPublicationStatus,
  testDatabase,
} from '@daoyuan/publication/testing/persistence-fixture';

import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import { createWorkshopPublicationRecoveryService } from './expired-workflow-recovery';
import { registerWorkshopPublicationManualRetry } from './manual-retry';

beforeEach(openPublicationDatabase);
afterEach(closePublicationDatabase);

const address = initialPublicationAddress(`publication-${ids.initialAttempt}`);
const fence = { ...address, generation: 1 };
const leaseExpiredFailure = {
  code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
  classification: 'infrastructure',
  retryable: true,
};

function recovery(environment: 'preview' | 'production' = 'preview') {
  return createWorkshopPublicationRecoveryService(environment, testDatabase.execute);
}

function retry() {
  return inTransaction(transaction => registerWorkshopPublicationManualRetry(actor, transaction, {
    releasePublicationId: ids.publication,
    clientRequestId: ids.retryAttempt,
  }));
}

async function expectNoReleaseOrRequest() {
  await expect(testDatabase.database.query(`
    select (select count(*)::int from workshop_package_releases
      where release_publication_id = $1) releases,
      (select count(*)::int from workshop_registry_publication_requests
      where release_publication_id = $1) requests
  `, [ids.publication])).resolves.toMatchObject({ rows: [{ releases: 0, requests: 0 }] });
}

describe('Pre-Registry publication lease settlement', () => {
  it.each([false, true])('settles lost execution with a sealed build: %s, exposing a retryable failure', async (build) => {
    const service = createStepService();
    await service.registerAndClaimAttempt(address);
    if (build) await service.buildAndPublishArtifact(fence);
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([]);
    await expirePublicationLeases();
    const before = await readPublicationStatus(ids.publication);
    await expect(recovery('production').settleExpiredPreRegistry()).resolves.toEqual([]);

    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([fence]);

    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed', executable: true, releaseId: null, attemptCount: 1,
      attempts: [{
        status: 'failed', generation: 1, workflowRunId: address.workflowRunId,
        lease: before.attempts[0]!.lease,
        failure: { data: leaseExpiredFailure },
        finishedAt: expect.any(String),
      }],
    });
    await expect(readPublicationOperations()).resolves.toMatchObject({
      ok: true, value: { items: [{
        status: 'failed', canRetry: true, failure: leaseExpiredFailure,
      }] },
    });
    // Settlement is not a build restart, does not consume recovery attempts,
    // and leaves an already sealed build available to an explicit manual retry.
    await expect(testDatabase.database.query(`
      select recovery_attempt_count,
        (select count(*)::int from workshop_publication_builds
          where release_publication_id = $1) builds
      from workshop_publication_attempts where attempt_id = $2
    `, [ids.publication, ids.initialAttempt])).resolves.toMatchObject({
      rows: [{ recovery_attempt_count: 0, builds: build ? 1 : 0 }],
    });
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([]);
    await expectNoReleaseOrRequest();
  });

  it('rolls back interrupted settlement and completes it on the next scan', async () => {
    await createStepService().registerAndClaimAttempt(address);
    await expirePublicationLeases();
    await testDatabase.database.exec(`
      create function workshop_test_interrupt_settlement() returns trigger
      language plpgsql as $$ begin raise exception 'interrupted settlement'; end; $$;
      create trigger workshop_test_interrupt_settlement
      before update of status on workshop_publication_attempts
      for each row when (new.status = 'failed')
      execute function workshop_test_interrupt_settlement();
    `);

    await expect(recovery().settleExpiredPreRegistry()).rejects.toThrow();
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running', attempts: [{ status: 'running', failure: null }],
    });
    await testDatabase.database.exec(`
      drop trigger workshop_test_interrupt_settlement on workshop_publication_attempts;
      drop function workshop_test_interrupt_settlement();
    `);
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([fence]);
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({ status: 'failed' });
  });

  it('rejects late execution and failure recording after settlement', async () => {
    const service = createStepService();
    const persistence = createDrizzleWorkshopPublicationPersistence();
    await service.registerAndClaimAttempt(address);
    await expirePublicationLeases();

    await recovery().settleExpiredPreRegistry();
    await expect(inTransaction(transaction => persistence.renewLease(transaction, fence)))
      .resolves.toMatchObject({ ok: false, code: 'fence_lost' });
    await expect(service.registerAndClaimAttempt(address)).rejects.toMatchObject({
      code: 'PUBLICATION_FENCE_LOST',
    });
    await expect(service.buildAndPublishArtifact(fence)).rejects.toMatchObject({
      code: 'PUBLICATION_FENCE_LOST',
    });
    await expect(service.recordExecutionFailure({
      address: fence,
      failure: {
        code: 'PUBLICATION_LATE_FAILURE', classification: 'infrastructure',
        retryable: false, safeMessage: 'A late worker must not replace the recorded failure',
      },
    })).rejects.toMatchObject({ code: 'PUBLICATION_FENCE_LOST' });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'failed', attempts: [{ failure: { data: leaseExpiredFailure } }],
    });
    await expectNoReleaseOrRequest();
  });

  it('leaves a late worker alone when renewal wins the publication lock first', async () => {
    await createStepService().registerAndClaimAttempt(address);
    await expirePublicationLeases();
    await expect(inTransaction(transaction => (
      createDrizzleWorkshopPublicationPersistence().renewLease(transaction, fence)
    ))).resolves.toMatchObject({ ok: true });
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([]);
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({ status: 'running' });
  });

  it.each(['settlement', 'reviewer'] as const)('preserves idempotent manual retry when %s wins first', async (winner) => {
    const service = createStepService();
    await service.registerAndClaimAttempt(address);
    await expirePublicationLeases();
    if (winner === 'settlement') await recovery().settleExpiredPreRegistry();
    const registration = await retry();
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([]);
    expect(registration).toMatchObject({ changed: true, preparation: { attemptId: ids.retryAttempt } });
    await expect(retry()).resolves.toMatchObject({ changed: false });
    const nextAddress = { ...address, attemptId: ids.retryAttempt, workflowRunId: `publication-${ids.retryAttempt}` };
    await expect(service.registerAndClaimAttempt(nextAddress)).resolves.toMatchObject({
      status: 'acquired', generation: 2,
    });
    await expect(recovery().settleExpiredPreRegistry()).resolves.toEqual([]);
    await expect(service.buildAndPublishArtifact(fence)).rejects.toMatchObject({
      code: 'PUBLICATION_FENCE_LOST',
    });
    await expect(readPublicationStatus(ids.publication)).resolves.toMatchObject({
      status: 'running', attemptCount: 2, attempts: [
        { status: 'failed', generation: 1, failure: { data: leaseExpiredFailure } },
        { status: 'running', generation: 2, attemptId: ids.retryAttempt },
      ],
    });
    await expectNoReleaseOrRequest();
  });
});
