import 'server-only';

import { createHash } from 'node:crypto';

import type { WorkshopBlobMetadata } from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server';
import {
  withReplicaFixtureWrites,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { MaterializedAuthoringDraftData } from '@daoyuan/domain/mod-content';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import {
  createStoredSubmissionContent,
  createTestEntryContentStore,
  createValidScriptValidationDraft,
  createValidValidationSnapshot,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import type { ScriptReviewReportDataV1 } from '@daoyuan/script-review/domain/report';
import { scriptReviewReportFixtureIds } from '@daoyuan/script-review/testing/report-fixtures';

import { createDrizzleScriptReviewAttemptPersistence } from '../drizzle-persistence';
import type { ScriptReviewReportDescriptor } from '../persistence';
import { createDrizzleScriptReviewReportCleanupParticipant } from '../report-cleanup-participant';
import type { ScriptReviewReportStore } from '../report-storage';

/** The submission lineage rows one integration test seeds. */
export type ScriptReviewSubmissionFixtureIds = Readonly<{
  profile: string;
  packageRecord: string;
  workItem: string;
  draft: string;
  snapshot: string;
  validationRun: string;
  submission: string;
  claimToken: string;
}>;

/** The Regex/script resources of every seeded submission. */
export const scriptReviewTestEntryContent = createTestEntryContentStore();

/** Attempt persistence that reads the seeded submissions' resources. */
export function createScriptReviewTestAttemptPersistence() {
  return createDrizzleScriptReviewAttemptPersistence({ entryContent: () => scriptReviewTestEntryContent.resolver });
}

/**
 * Seeds a committed submission whose passing run froze the Draft's content
 * (a script Draft unless given), and the publisher profiles that start
 * retries or decide, which attempt and decision rows reference.
 */
export async function seedScriptReviewSubmission(
  testDatabase: WorkshopPGliteTestDatabase,
  input: Readonly<{
    ids: ScriptReviewSubmissionFixtureIds;
    snapshotHash: string;
    draft?: MaterializedAuthoringDraftData;
    publisherProfileIds?: readonly string[];
  }>,
): Promise<void> {
  const { ids, snapshotHash } = input;
  const projected = projectValidationSnapshotToSubmissionContent(
    createValidValidationSnapshot({ draft: input.draft ?? createValidScriptValidationDraft() }),
  );
  if (!projected.success) throw new Error('The fixture Draft does not project to submission content');
  const envelope = submissionContentCodec.encode(
    createStoredSubmissionContent(projected.data, scriptReviewTestEntryContent).content,
  );
  const { sha256: contentHash, payloadBytes } = canonicalJsonIdentity(envelope);
  const { database } = testDatabase;
  for (const [index, profileId] of (input.publisherProfileIds ?? []).entries()) {
    const digit = (index + 1).toString(16);
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, last_known_username, last_known_display_name
      ) values ($1, $2, $3, $4, $4)
    `, [profileId, `dsk_v1_${digit.repeat(64)}`, `pub_v1_${digit.repeat(32)}`, `publisher-${digit}`]);
  }
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 0, $5, $6, '{"schemaVersion":3,"data":{}}'::jsonb, 32, $7)
    `, [ids.snapshot, ids.packageRecord, ids.workItem, ids.draft, 'a'.repeat(64), snapshotHash, ids.profile]);
    await database.query(`
      insert into workshop_validation_runs (
        validation_run_id, snapshot_id, ruleset_version,
        status, workflow_run_id, dispatch_acknowledged_at,
        claim_token, claim_generation, attempt_count, claim_acquired_at,
        report_envelope, report_hash, error_count, warning_count, info_count,
        submission_candidate_envelope, submission_content_hash, submission_payload_bytes,
        created_by_profile_id, started_at, completed_at
      ) values (
        $1, $2, 'test-ruleset', 'completed', $9, now(),
        $3, 1, 1, now(), '{"schemaVersion":1,"data":{}}'::jsonb, $4, 0, 0, 0,
        $5::jsonb, $6, $7, $8, now(), now()
      )
    `, [
      ids.validationRun, ids.snapshot, ids.claimToken, 'd'.repeat(64),
      JSON.stringify(envelope), contentHash, payloadBytes, ids.profile, `script-review-fixture-${ids.validationRun}`,
    ]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id,
        validation_run_id, content_hash, review_queue_summary_envelope,
        version, submitted_by_profile_id
      ) values (
        $1, $2, 'snow', $3, $4, $5,
        '{"schemaVersion":1,"data":{"packageId":"snow","packageType":"mod","version":"1.0.0","displayName":"Snow"}}'::jsonb,
        '1.0.0', $6
      )
    `, [ids.submission, ids.packageRecord, ids.workItem, ids.validationRun, contentHash, ids.profile]);
  });
}

/**
 * Seeds the report fixture's submission and settles one initial attempt
 * failed with `report`, as a run that saved its partial report does.
 */
export async function seedFailedScriptReviewAttempt(
  testDatabase: WorkshopPGliteTestDatabase,
  input: Readonly<{
    ids: ScriptReviewSubmissionFixtureIds;
    attemptId: string;
    report: ScriptReviewReportDescriptor | null;
  }>,
): Promise<void> {
  const { ids, attemptId, report } = input;
  const { snapshotHash } = scriptReviewReportFixtureIds;
  const attempts = createScriptReviewTestAttemptPersistence();
  const run = { attemptId, workflowRunId: 'script-review-run' };
  await seedScriptReviewSubmission(testDatabase, { ids, snapshotHash, publisherProfileIds: [ids.profile] });
  await testDatabase.execute((database) => database.transaction((transaction) => (
    attempts.admitInitialAttempt(transaction, {
      attemptId,
      submissionId: ids.submission,
      expectedSnapshotHash: snapshotHash,
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
    })
  )));
  await testDatabase.execute((database) => database.transaction((transaction) => (
    attempts.startAttempt(transaction, run)
  )));
  await testDatabase.execute((database) => database.transaction((transaction) => (
    attempts.settleAttempt(transaction, {
      ...run,
      status: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_SANDBOX_UNAVAILABLE',
        stage: 'original_scan',
        retryable: true,
        safeMessage: 'The Sandbox was unavailable',
      },
      report,
    })
  )));
}

/**
 * Deletes an unpublished package as authoring does: Script Review's report
 * cleanup participant, then the cascade, in one transaction. Returns the
 * participant's outbox IDs.
 */
export function deleteScriptReviewPackage(
  testDatabase: WorkshopPGliteTestDatabase,
  packageRecordId: string,
  requestedAt = new Date(),
): Promise<readonly string[]> {
  const participant = createDrizzleScriptReviewReportCleanupParticipant();
  return testDatabase.execute((database) => database.transaction(async (transaction) => {
    const outboxIds = await participant(transaction, { packageRecordId, requestedAt });
    await transaction.execute(`delete from workshop_submissions where package_record_id = '${packageRecordId}'`);
    return outboxIds;
  }));
}

type StoredObject = Readonly<{ bytes: Buffer; contentType: string; etag: string }>;

/**
 * A private report store in memory that, like the Blob store, writes each
 * pathname once and checks the declared checksum. `loseWriteResponse` stores
 * the object and then fails, as a lost write response does; `failDelete`
 * makes every delete fail and `keepDeleted` acknowledges deletes it ignores.
 */
export function createMemoryScriptReviewReportStore(options: Readonly<{
  loseWriteResponse?: boolean;
  failDelete?: boolean;
  keepDeleted?: boolean;
}> = {}) {
  const objects = new Map<string, StoredObject>();
  const metadata = (pathname: string, object: StoredObject): WorkshopBlobMetadata<'private'> => ({
    pathname,
    url: `https://private.example.test/${pathname}`,
    contentType: object.contentType,
    contentDisposition: 'inline',
    cacheControl: 'private, max-age=31536000',
    etag: object.etag,
    size: object.bytes.byteLength,
    uploadedAt: new Date('2026-10-28T00:00:00Z'),
  });
  const store = {
    async put(input) {
      if (objects.has(input.pathname)) throw new WorkshopBlobPreconditionFailedError();
      const bytes = Buffer.from(input.body as string, 'utf8');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (input.expectedSha256 !== sha256) throw new Error('Checksum mismatch');
      const object = { bytes, contentType: input.contentType, etag: `"${sha256}"` };
      objects.set(input.pathname, object);
      if (options.loseWriteResponse) throw new Error('Lost write response');
      const { url, contentType, contentDisposition, etag } = metadata(input.pathname, object);
      return { pathname: input.pathname, url, contentType, contentDisposition, etag, verifiedSha256: sha256 };
    },
    async head(pathname) {
      const object = objects.get(pathname);
      return object ? metadata(pathname, object) : null;
    },
    async get(pathname) {
      const object = objects.get(pathname);
      if (!object) return null;
      return {
        stream: new Blob([new Uint8Array(object.bytes)]).stream(),
        metadata: metadata(pathname, object),
      };
    },
    // Like the R2 adapter: a missing object is already deleted and `ifMatch` checks the ETag.
    async delete(pathname, deleteOptions) {
      if (options.failDelete) throw new Error('Delete failed');
      const object = objects.get(pathname);
      if (!object) return;
      if (deleteOptions?.ifMatch !== undefined && deleteOptions.ifMatch !== object.etag) {
        throw new WorkshopBlobPreconditionFailedError();
      }
      if (!options.keepDeleted) objects.delete(pathname);
    },
  } satisfies ScriptReviewReportStore;
  return { store, objects };
}

/**
 * The original scan and webcrack failed, so the fixture attempt settled
 * failed with partial evidence.
 */
export function failedScriptReviewReport(overrides: Partial<ScriptReviewReportDataV1> = {}): ScriptReviewReportDataV1 {
  const { attemptId, submissionId, snapshotHash } = scriptReviewReportFixtureIds;
  return {
    attemptId,
    submissionId,
    snapshotHash,
    stages: {
      precheck: { outcome: 'succeeded' },
      original_scan: { outcome: 'failed', detail: 'Sandbox unavailable' },
      deobfuscation: { outcome: 'failed', detail: 'Sandbox unavailable' },
      derived_scan: { outcome: 'not_applicable' },
      classification: { outcome: 'failed' },
      agent_review: { outcome: 'not_attempted' },
    },
    configuration: {
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
      tools: [],
      models: [],
      references: [],
    },
    classification: null,
    agent: { kind: 'not_run', reason: 'Analysis stopped before Agent review' },
    overallReview: null,
    comments: [],
    ...overrides,
  };
}
