import 'server-only';

import { createHash } from 'node:crypto';

import {
  buildScriptReviewReportBlobPathname,
  readWorkshopBlobWithinLimit,
  sameWorkshopBlobEtag,
  type ServerOwnedBlobPathname,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { WorkshopBlobPreconditionFailedError } from '@daoyuan/blob/workshop/server/errors';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import {
  SCRIPT_REVIEW_REPORT_MAX_BYTES,
  scriptReviewReportCodec,
  scriptReviewReportIsComplete,
  type ScriptReviewReportDataV1,
} from '@daoyuan/script-review/domain/report';

import type { ScriptReviewAttempt, ScriptReviewReportDescriptor } from './persistence';

const REPORT_CONTENT_TYPE = 'application/json';
// Each attempt's report object is immutable, so private caches may keep it.
const REPORT_CACHE_CONTROL_MAX_AGE = 31_536_000;

export type ScriptReviewReportStore = Pick<WorkshopBlobStorePort<'private'>, 'get' | 'head' | 'put' | 'delete'>;
/** Reading needs only `get`, so pages can bind a read-only private store. */
export type ScriptReviewReportReader = Pick<ScriptReviewReportStore, 'get'>;
/** Deleting needs only `head` and `delete`, so report cleanup cannot write reports. */
export type ScriptReviewReportEraser = Pick<ScriptReviewReportStore, 'head' | 'delete'>;

type ReportedAttempt = Pick<
  ScriptReviewAttempt,
  | 'attemptId'
  | 'submissionId'
  | 'packageRecordId'
  | 'snapshotHash'
  | 'status'
  | 'reviewConfigurationId'
  | 'agentBypassThreshold'
> & Readonly<{ report: ScriptReviewReportDescriptor }>;

export class ScriptReviewReportTooLargeError extends Error {
  readonly code = 'SCRIPT_REVIEW_REPORT_TOO_LARGE';

  constructor(readonly byteLength: number, options?: ErrorOptions) {
    super(`Script Review report of ${byteLength} bytes exceeds its stored limit`, options);
    this.name = 'ScriptReviewReportTooLargeError';
  }
}

export class ScriptReviewReportIntegrityError extends Error {
  readonly _tag = 'ScriptReviewReportIntegrityError' as const;
  readonly code = 'SCRIPT_REVIEW_REPORT_INTEGRITY';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ScriptReviewReportIntegrityError';
  }
}

/** The object was still present after its verified delete; deleting again may succeed. */
export class ScriptReviewReportDeleteUnconfirmedError extends Error {
  readonly _tag = 'ScriptReviewReportDeleteUnconfirmedError' as const;
  readonly code = 'SCRIPT_REVIEW_REPORT_DELETE_UNCONFIRMED';

  constructor(options?: ErrorOptions) {
    super('Script Review report object is still present after its delete', options);
    this.name = 'ScriptReviewReportDeleteUnconfirmedError';
  }
}

function reportPathname(
  packageRecordId: string,
  report: Pick<ScriptReviewReportDataV1, 'attemptId' | 'submissionId'>,
): ServerOwnedBlobPathname {
  return buildScriptReviewReportBlobPathname({
    packageRecordId,
    submissionId: report.submissionId,
    attemptId: report.attemptId,
  });
}

async function readVerifiedBytes(
  store: ScriptReviewReportReader,
  pathname: ServerOwnedBlobPathname,
  expected: Omit<ScriptReviewReportDescriptor, 'pathname'>,
): Promise<Buffer> {
  const read = await store.get(pathname);
  if (!read) throw new ScriptReviewReportIntegrityError('Script Review report object is missing');
  if (
    read.metadata.size !== expected.byteLength
    || !sameWorkshopBlobEtag(read.metadata.etag, expected.etag)
  ) {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- releasing a body this read already rejected; the integrity error below is the failure
    void read.stream.cancel().catch(() => undefined);
    throw new ScriptReviewReportIntegrityError('Script Review report object was replaced');
  }
  const bytes = await readWorkshopBlobWithinLimit(read, expected.byteLength);
  if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) {
    throw new ScriptReviewReportIntegrityError('Script Review report bytes do not match their hash');
  }
  return bytes;
}

/**
 * Stores one attempt's canonical report bytes create-only. A replay after a
 * lost write response accepts only the identical existing object.
 */
export async function writeScriptReviewReport(
  store: ScriptReviewReportStore,
  input: Readonly<{
    packageRecordId: string;
    report: ScriptReviewReportDataV1;
    signal?: AbortSignal;
  }>,
): Promise<ScriptReviewReportDescriptor> {
  const envelope = scriptReviewReportCodec.encode(input.report);
  const { canonicalJson, sha256, payloadBytes } = canonicalJsonIdentity(envelope);
  if (payloadBytes > SCRIPT_REVIEW_REPORT_MAX_BYTES) {
    throw new ScriptReviewReportTooLargeError(payloadBytes);
  }
  const pathname = reportPathname(input.packageRecordId, input.report);
  let etag: string;
  try {
    const written = await store.put({
      pathname,
      body: canonicalJson,
      contentType: REPORT_CONTENT_TYPE,
      cacheControlMaxAge: REPORT_CACHE_CONTROL_MAX_AGE,
      maximumSizeInBytes: SCRIPT_REVIEW_REPORT_MAX_BYTES,
      expectedSha256: sha256,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    if (written.verifiedSha256 !== sha256) {
      throw new ScriptReviewReportIntegrityError('Script Review report write was not verified');
    }
    etag = written.etag;
  } catch (cause) {
    if (!(cause instanceof WorkshopBlobPreconditionFailedError)) throw cause;
    const existing = await store.head(pathname);
    if (!existing) {
      throw new ScriptReviewReportIntegrityError('Script Review report object is missing', { cause });
    }
    etag = existing.etag;
    await readVerifiedBytes(store, pathname, { sha256, byteLength: payloadBytes, etag });
  }
  return Object.freeze({ pathname, sha256, byteLength: payloadBytes, etag });
}

/** Reads the exact report an attempt recorded, bound to that attempt's submitted bytes. */
export async function readScriptReviewReport(
  store: ScriptReviewReportReader,
  attempt: ReportedAttempt,
): Promise<ScriptReviewReportDataV1> {
  const pathname = reportPathname(attempt.packageRecordId, attempt);
  if (attempt.report.pathname !== pathname) {
    throw new ScriptReviewReportIntegrityError('Script Review report is not owned by its attempt');
  }
  const bytes = await readVerifiedBytes(store, pathname, attempt.report);
  let report: ScriptReviewReportDataV1;
  try {
    report = scriptReviewReportCodec.decodeJson(bytes.toString('utf8')).data;
  } catch (cause) {
    throw new ScriptReviewReportIntegrityError('Script Review report body is invalid', { cause });
  }
  if (
    report.attemptId !== attempt.attemptId
    || report.submissionId !== attempt.submissionId
    || report.snapshotHash !== attempt.snapshotHash
    || report.configuration.reviewConfigurationId !== attempt.reviewConfigurationId
    || report.configuration.agentBypassThreshold !== attempt.agentBypassThreshold
    || scriptReviewReportIsComplete(report) !== (attempt.status === 'completed')
  ) {
    throw new ScriptReviewReportIntegrityError('Script Review report does not match its attempt');
  }
  return report;
}

/**
 * Deletes exactly the report object its attempt recorded. An absent object is
 * already gone. Reports are written once, so an object whose size or ETag
 * differs from the descriptor is never touched and is an integrity error.
 */
export async function deleteScriptReviewReport(
  store: ScriptReviewReportEraser,
  input: Readonly<{
    packageRecordId: string;
    attemptId: string;
    submissionId: string;
    report: Pick<ScriptReviewReportDescriptor, 'pathname' | 'byteLength' | 'etag'>;
    signal?: AbortSignal;
  }>,
): Promise<void> {
  const pathname = reportPathname(input.packageRecordId, input);
  if (input.report.pathname !== pathname) {
    throw new ScriptReviewReportIntegrityError('Script Review report is not owned by its attempt');
  }
  const options = input.signal === undefined ? {} : { signal: input.signal };
  const current = await store.head(pathname, options);
  if (current === null) return;
  if (current.size !== input.report.byteLength || !sameWorkshopBlobEtag(current.etag, input.report.etag)) {
    throw new ScriptReviewReportIntegrityError('Script Review report object was replaced');
  }
  await store.delete(pathname, { ...options, ifMatch: input.report.etag });
  if (await store.head(pathname, options) !== null) throw new ScriptReviewReportDeleteUnconfirmedError();
}
