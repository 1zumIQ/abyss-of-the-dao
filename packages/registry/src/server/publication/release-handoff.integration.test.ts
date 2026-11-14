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
  packageId,
  sourceLineage,
} from '@daoyuan/publication/testing/persistence-fixture';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';

beforeEach(openPublicationDatabase);
afterEach(closePublicationDatabase);

it('protects the committed release handoff before its Queue send and lets redrive find it', async () => {
  const publication = createDrizzleWorkshopPublicationPersistence();
  const registry = createDrizzleRegistryPublicationPersistence();
  const fence = initialPublicationAddress('registry-handoff-workflow');
  const recovery = createWorkshopPublicationReconciliationService('preview', inTransaction);
  const workflow = createStepService();

  await expect(workflow.registerAndClaimAttempt(fence)).resolves.toEqual({ status: 'acquired' });
  const [candidate] = await recovery.listUnsettled();
  expect(candidate).toEqual({ ...fence, attemptStatus: 'running' });

  const requestId = '019b1022-8a8e-7a86-96e8-3d458ac38501';
  const releaseDocumentObjectId = '019b1022-8a8e-7a86-96e8-3d458ac38502';
  const publishedAt = '2026-07-20T00:00:00.000Z';
  await inTransaction(async transaction => {
    const current = await publication.assertCurrentAttempt(transaction, fence);
    if (!current.ok) throw new Error('Publication attempt is not current');
    const pkg = await registry.readReleasePackageProjection(transaction, { packageRecordId: ids.packageRecord, environment: 'preview' });
    if (pkg?.type !== 'mod') throw new Error('Publication fixture has no publisher authority');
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
        package: { packageRecordId: ids.packageRecord, packageId, type: 'mod', publisher: pkg.publisher },
        targetPackage: { packageId, type: 'mod', availability: 'available', publisher: pkg.publisher, releases: [release] },
      }),
    });
  });

  // A reconciliation scan started before the handoff; no Queue send took place.
  await expect(recovery.listUnsettled()).resolves.toEqual([]);
  await expect(recovery.settleTerminal(candidate!)).resolves.toBe('handed_off');
  await expect(inTransaction(transaction => registry.readPendingRequestIds(transaction, 'preview')))
    .resolves.toEqual([requestId]);
  await expect(inTransaction(transaction => publication.readRegistryHandoffFence(transaction, {
    releasePublicationId: fence.releasePublicationId, attemptId: fence.attemptId,
  }))).resolves.toEqual({ ok: true, value: fence });
});
