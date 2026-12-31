import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import type { RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { runPromise } from '@daoyuan/effect-kit/run';
import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain/metadata-queue-message';
import { workshopFailureFingerprint } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { createRegistryCardManifestSetV1, validateCardManifestDrift } from './maintenance';
import { consumeRegistryMetadataQueueBatch, REGISTRY_METADATA_QUEUE_MAX_RETRIES } from './metadata-queue-consumer';
import { RegistryPublicationPersistenceError } from './persistence';

const missingPackageId = `mod:pub_v1_${'a'.repeat(32)}.missing`;
const messageId = '6b1c1d0f3f1c4a5e9a0f2f7f0c1d2e3f';

type Report = Readonly<{ failure: SanitizedWorkshopFailure; error: unknown }>;

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.restoreAllMocks();
});

/** The records and errors of one maintenance message whose reconciliation fails with `error`. */
async function deliver(error: unknown, attempts = 1): Promise<readonly Report[]> {
  const reports: Report[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  installWorkshopFailureReporter((reported, context) => {
    const failure = reportWorkshopServerFailure(reported, 'cloudflare-worker', context);
    if (failure !== null) reports.push({ failure, error: reported });
    return failure;
  });
  const unused = () => { throw new Error('not used by a maintenance message'); };
  await consumeRegistryMetadataQueueBatch([{
    id: messageId,
    body: registryMetadataQueueMessageCodec.encode({ kind: 'card_manifest_reconciliation' }),
    attempts,
    ack: unused,
    retry: () => undefined,
  }], {
    getWriter: () => ({
      recoverReadySnapshot: async () => ({ status: 'unchanged' }), publishRequest: unused, readPendingRequestIds: unused,
    }),
    getMaintenanceService: () => ({
      runCardManifestReconciliation: () => Promise.reject(error), runScheduledMaintenance: unused,
    }),
    refreshConsumerPages: unused,
    projectRefreshFailure: unused,
    sendQueueMessage: unused,
    startWikiWork: unused,
  });
  return reports;
}

function driftFailure(target: Parameters<typeof validateCardManifestDrift>[0], core: string): Promise<unknown> {
  const index = { packages: [{
    packageId: `mod:pub_v1_${'a'.repeat(32)}.drift_fixture`,
    type: 'mod',
    availability: 'available',
    releases: [{
      version: '1.0.0', counts: { worldbookEntries: 1 }, artifact: { sha256: 'b'.repeat(64) },
      dependencies: { 'daoyuan.core': core }, conflicts: {},
    }],
  }] } as unknown as RegistryIndex;
  return runPromise(validateCardManifestDrift(target, index)).then(
    () => { throw new Error('The drift was accepted'); },
    (error: unknown) => error,
  );
}

describe('Registry maintenance failures at the Queue consumer', () => {
  it('names an incompatible drift, an unknown target and a missing column apart, with their causes', async () => {
    const card = await loadPublishedCardManifest('5.2.0');
    const incompatible = await driftFailure(createRegistryCardManifestSetV1([card]), '^9.0.0');
    const unknownTarget = await driftFailure({
      hash: 'unused',
      manifests: [{ ...card, components: [
        ...card.components,
        {
          id: 'daoyuan.drift_component', displayName: 'Drift component', description: '', required: false,
          memberEntryIds: [], dependencies: { [missingPackageId]: '^1.0.0' }, conflicts: {},
        },
      ] }],
    }, '^5.0.0');
    const driver = Object.assign(new Error('column "publisher_projection_changed" does not exist'), { code: '42703' });
    const missingColumn = new RegistryPublicationPersistenceError(
      'infrastructure', 'Registry publication persistence operation failed',
      { cause: new Error('Failed query', { cause: driver }) },
    );

    const reports: Report[] = [];
    for (const error of [incompatible, unknownTarget, missingColumn]) reports.push(...await deliver(error));

    expect(reports.map(({ failure }) => [failure.error.kind, failure.error.reason, failure.error.classification])).toEqual([
      ['WorkshopRegistryMaintenanceError', 'drift_incompatible', undefined],
      ['WorkshopRegistryMaintenanceError', 'catalog_invalid', undefined],
      ['RegistryPublicationPersistenceError', 'database_schema', 'database_schema'],
    ]);
    expect(reports[2]!.failure.error.code).toBe('42703');
    expect(new Set(reports.map(({ failure }) => workshopFailureFingerprint(failure).join('|'))).size).toBe(3);
    expect(reports.map(({ error }) => (error as Error).cause)).toEqual([
      expect.objectContaining({ reason: 'release_incompatible' }),
      expect.objectContaining({ code: 'INVALID_CARD_MANIFEST_CATALOG' }),
      expect.objectContaining({ cause: driver }),
    ]);
  });

  it('never groups two unknown storage defects, and leaves a refused connection to the database', async () => {
    const groups: string[] = [];
    for (const cause of [
      new TypeError('Cannot read properties of undefined'),
      Object.assign(new Error('socket closed'), { _tag: 'WorkshopDatabaseConnectError', component: 'database', reason: 'connect-failed', code: 'WORKSHOP_DATABASE_CONNECT_FAILED' }),
    ]) {
      const [report] = await deliver(new RegistryPublicationPersistenceError('infrastructure', 'failed', { cause }));
      groups.push(workshopFailureFingerprint(report!.failure).slice(0, 4).join('/'));
    }
    expect(groups).toEqual(['{{ default }}/workshop/cloudflare-worker/registry', 'workshop/component/database/connect-failed']);
  });

  it('reports the first and the last delivery as errors and those between as warnings of one work item', async () => {
    const attempts = [1, 2, REGISTRY_METADATA_QUEUE_MAX_RETRIES, REGISTRY_METADATA_QUEUE_MAX_RETRIES + 1];
    const records: unknown[] = [];
    for (const attempt of attempts) {
      const [report] = await deliver(new Error('maintenance failed'), attempt);
      const { level, attempt: recorded, terminal, workItemId } = report!.failure;
      records.push({ level, attempt: recorded, terminal, workItemId });
    }

    expect(records).toEqual([
      { level: 'error', attempt: 1, terminal: false, workItemId: messageId },
      { level: 'warning', attempt: 2, terminal: false, workItemId: messageId },
      { level: 'warning', attempt: 32, terminal: false, workItemId: messageId },
      { level: 'error', attempt: 33, terminal: true, workItemId: messageId },
    ]);
  });
});
