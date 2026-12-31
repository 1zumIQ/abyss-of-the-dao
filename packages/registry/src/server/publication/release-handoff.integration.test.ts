import { afterEach, beforeEach, expect, it } from 'vitest';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { createDrizzleWorkshopPublicationPersistence } from '@daoyuan/publication/server/drizzle-persistence';
import { createWorkshopPublicationReconciliationService } from '@daoyuan/publication/server/workflow-reconciliation';
import {
  closePublicationDatabase,
  createStepService,
  ids,
  initialPublicationAddress,
  inTransaction,
  openPublicationDatabase,
  sharePublicationDatabaseAcrossFile,
  packageId,
  sourceLineage,
} from '@daoyuan/publication/testing/persistence-fixture';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import { registryPublicationHandoff } from './handoff';
import { registryPublicationFailureCodec } from './persistence';

sharePublicationDatabaseAcrossFile();
beforeEach(openPublicationDatabase);
afterEach(closePublicationDatabase);

const registry = createDrizzleRegistryPublicationPersistence();
const requestId = '019b1022-8a8e-7a86-96e8-3d458ac38501';

/** Claims the initial attempt and returns the running candidate a scan took before the handoff. */
async function claimAndScan() {
  const fence = initialPublicationAddress();
  const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction, registryPublicationHandoff);
  await expect(createStepService(registryPublicationHandoff).registerAndClaimAttempt(fence)).resolves.toEqual({ status: 'acquired' });
  const [candidate] = await recovery.listUnsettled();
  expect(candidate).toEqual({ ...fence, attemptStatus: 'running' });
  return Object.freeze({ fence, recovery, candidate: candidate! });
}

/** Commits Registry's release request for the running attempt; no Queue send follows. */
async function prepareReleaseRequest(fence: ReturnType<typeof initialPublicationAddress>) {
  const publication = createDrizzleWorkshopPublicationPersistence(registryPublicationHandoff);
  const releaseDocumentObjectId = '019b1022-8a8e-7a86-96e8-3d458ac38502';
  const publishedAt = '2026-07-20T00:00:00.000Z';
  await inTransaction(async transaction => {
    const current = await publication.assertCurrentAttempt(transaction, fence);
    if (!current.ok) throw new Error('Publication attempt is not current');
    const pkg = await registry.readReleasePackageProjection(transaction, { packageRecordId: ids.packageRecord, environment: 'preview' });
    if (pkg.package.type !== 'mod') throw new Error('Publication fixture has no publisher authority');
    const { version } = sourceLineage;
    const release = {
      version, availability: 'available' as const, displayName: 'Registry handoff',
      summary: 'Release waiting for its Queue message', tags: ['utility' as const],
      publishedAt, contentVersion: 1 as const,
      counts: { openingPresets: 0, dependencies: 1, conflicts: 0, worldbookEntries: 1,
        characterEntries: 0, regexEntries: 0, scriptEntries: 0, styles: 0, assets: 0 },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' }, conflicts: {}, thumbnail: null,
      artifact: { sha256: 'a'.repeat(64), byteLength: 1024, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
      releaseDocument: {
        pathname: `packages/${ids.packageRecord}/releases/${version}/release-document.json`,
        sha256: 'b'.repeat(64), byteLength: 256, mediaType: 'application/json' as const,
      },
    };
    await registry.prepareRequest(transaction, {
      requestId, releaseDocumentObjectId, environment: 'preview', trustDomain: 'preview',
      idempotencyKey: `release:${fence.releasePublicationId}:attempt:${fence.attemptId}`,
      sourceChangedAt: publishedAt, packageRecordId: ids.packageRecord,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
        kind: 'release_published', releasePublicationId: fence.releasePublicationId,
        plannedReleaseId: ids.plannedRelease, release, publisherAuthority: pkg.publisherAuthority,
        package: { packageRecordId: ids.packageRecord, packageId, type: 'mod', publisher: pkg.package.publisher },
        targetPackage: { packageId, type: 'mod', availability: 'available', publisher: pkg.package.publisher, releases: [release] },
      }),
    });
  });
  return publication;
}

it('protects the committed release handoff before its Queue send and lets redrive find it', async () => {
  const { fence, recovery, candidate } = await claimAndScan();
  const publication = await prepareReleaseRequest(fence);

  // A reconciliation scan started before the handoff; no Queue send took place.
  await expect(recovery.listUnsettled()).resolves.toEqual([]);
  await expect(recovery.settleTerminal(candidate)).resolves.toBe('handed_off');
  await expect(inTransaction(transaction => registry.readPendingRequestIds(transaction, 'preview')))
    .resolves.toEqual([requestId]);
  await expect(inTransaction(transaction => publication.readRegistryHandoffFence(transaction, {
    releasePublicationId: fence.releasePublicationId, attemptId: fence.attemptId,
  }))).resolves.toEqual({ ok: true, value: fence });
});

it('returns the attempt to Publication once Registry fails its release request', async () => {
  const { fence, recovery } = await claimAndScan();
  await prepareReleaseRequest(fence);
  await inTransaction(async transaction => {
    await registry.startRequest(transaction, requestId);
    await registry.recordPreCasFailure(transaction, {
      requestId,
      failureEnvelope: registryPublicationFailureCodec.encode({
        code: 'INDEX_WRITE_FAILED',
        phase: 'publish_objects',
        retryable: true,
      }),
    });
  });

  await expect(recovery.listUnsettled()).resolves.toEqual([{ ...fence, attemptStatus: 'running' }]);
});
