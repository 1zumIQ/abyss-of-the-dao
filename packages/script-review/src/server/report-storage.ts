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
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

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

const readVerifiedBytes = Effect.fn('script-review.read-verified-bytes')(function* (
  store: ScriptReviewReportReader,
  pathname: ServerOwnedBlobPathname,
  expected: Omit<ScriptReviewReportDescriptor, 'pathname'>,
): Effect.fn.Return<Buffer, unknown> {
  const read = yield* portStep(() => store.get(pathname));
  if (!read) return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report object is missing'));
  if (
    read.metadata.size !== expected.byteLength
    || !sameWorkshopBlobEtag(read.metadata.etag, expected.etag)
  ) {
    // Releasing a body this read already rejected; the integrity error below is the failure.
    fork(Effect.ignore(portStep(() => read.stream.cancel())));
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report object was replaced'));
  }
  const bytes = yield* portStep(() => readWorkshopBlobWithinLimit(read, expected.byteLength));
  if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) {
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report bytes do not match their hash'));
  }
  return bytes;
});

/**
 * Stores one attempt's canonical report bytes create-only. A replay after a
 * lost write response accepts only the identical existing object.
 */
export const writeScriptReviewReport = Effect.fn('script-review.write-script-review-report')(function* (
  store: ScriptReviewReportStore,
  input: Readonly<{
    packageRecordId: string;
    report: ScriptReviewReportDataV1;
  }>,
): Effect.fn.Return<ScriptReviewReportDescriptor, unknown> {
  const envelope = scriptReviewReportCodec.encode(input.report);
  const { canonicalJson, sha256, payloadBytes } = canonicalJsonIdentity(envelope);
  if (payloadBytes > SCRIPT_REVIEW_REPORT_MAX_BYTES) {
    return yield* Effect.fail(new ScriptReviewReportTooLargeError(payloadBytes));
  }
  const pathname = reportPathname(input.packageRecordId, input.report);
  const etag = yield* portStep((signal) => store.put({
    pathname,
    body: canonicalJson,
    contentType: REPORT_CONTENT_TYPE,
    cacheControlMaxAge: REPORT_CACHE_CONTROL_MAX_AGE,
    maximumSizeInBytes: SCRIPT_REVIEW_REPORT_MAX_BYTES,
    expectedSha256: sha256,
    signal,
  })).pipe(
    Effect.flatMap((written) => written.verifiedSha256 === sha256
      ? Effect.succeed(written.etag)
      : Effect.fail(new ScriptReviewReportIntegrityError('Script Review report write was not verified'))),
    // A replay after a lost write response finds the object already there.
    Effect.catchIf(
      (cause) => cause instanceof WorkshopBlobPreconditionFailedError,
      (cause) => Effect.gen(function* () {
        const existing = yield* portStep(() => store.head(pathname));
        if (!existing) {
          return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report object is missing', { cause }));
        }
        yield* readVerifiedBytes(store, pathname, { sha256, byteLength: payloadBytes, etag: existing.etag });
        return existing.etag;
      }),
    ),
  );
  return Object.freeze({ pathname, sha256, byteLength: payloadBytes, etag });
});

/** Reads the exact report an attempt recorded, bound to that attempt's submitted bytes. */
export const readScriptReviewReport = Effect.fn('script-review.read-script-review-report')(function* (
  store: ScriptReviewReportReader,
  attempt: ReportedAttempt,
): Effect.fn.Return<ScriptReviewReportDataV1, unknown> {
  const pathname = reportPathname(attempt.packageRecordId, attempt);
  if (attempt.report.pathname !== pathname) {
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report is not owned by its attempt'));
  }
  const bytes = yield* readVerifiedBytes(store, pathname, attempt.report);
  const report: ScriptReviewReportDataV1 = yield* Effect.try({
    try: () => scriptReviewReportCodec.decodeJson(bytes.toString('utf8')).data,
    catch: (cause) => new ScriptReviewReportIntegrityError('Script Review report body is invalid', { cause }),
  });
  if (
    report.attemptId !== attempt.attemptId
    || report.submissionId !== attempt.submissionId
    || report.snapshotHash !== attempt.snapshotHash
    || report.configuration.reviewConfigurationId !== attempt.reviewConfigurationId
    || report.configuration.agentBypassThreshold !== attempt.agentBypassThreshold
    || scriptReviewReportIsComplete(report) !== (attempt.status === 'completed')
  ) {
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report does not match its attempt'));
  }
  return report;
});

/**
 * Deletes exactly the report object its attempt recorded. An absent object is
 * already gone. Reports are written once, so an object whose size or ETag
 * differs from the descriptor is never touched and is an integrity error.
 */
export const deleteScriptReviewReport = Effect.fn('script-review.delete-script-review-report')(function* (
  store: ScriptReviewReportEraser,
  input: Readonly<{
    packageRecordId: string;
    attemptId: string;
    submissionId: string;
    report: Pick<ScriptReviewReportDescriptor, 'pathname' | 'byteLength' | 'etag'>;
  }>,
): Effect.fn.Return<void, unknown> {
  const pathname = reportPathname(input.packageRecordId, input);
  if (input.report.pathname !== pathname) {
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report is not owned by its attempt'));
  }
  const current = yield* portStep((signal) => store.head(pathname, { signal }));
  if (current === null) return;
  if (current.size !== input.report.byteLength || !sameWorkshopBlobEtag(current.etag, input.report.etag)) {
    return yield* Effect.fail(new ScriptReviewReportIntegrityError('Script Review report object was replaced'));
  }
  yield* portStep((signal) => store.delete(pathname, { signal, ifMatch: input.report.etag }));
  if ((yield* portStep((signal) => store.head(pathname, { signal }))) !== null) {
    return yield* Effect.fail(new ScriptReviewReportDeleteUnconfirmedError());
  }
});
