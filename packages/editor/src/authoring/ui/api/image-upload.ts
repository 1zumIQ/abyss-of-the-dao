'use client';
import * as Effect from 'effect/Effect';
import { v7 as uuidV7 } from 'uuid';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  parseRetryAfterMilliseconds,
  recordWorkshopRequestFailure,
  workshopDataErrorEnvelopeSchema,
  workshopRequestFailureContext,
  type WorkshopRequestFailureFacts,
  type WorkshopRequestReport,
} from '@daoyuan/workshop-client/data';
import { readInterruption } from '@daoyuan/monitoring/failure-facts';
import {
  FAILURE_ID_HEADER,
  LEGACY_WORKSHOP_FAILURE_ID_HEADER,
  RAY_ID_HEADER,
  readFailureIdHeader,
  readRayIdHeader,
} from '@daoyuan/monitoring/failure-reference';
import { noteWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  attachedNormalizedImageSchemaV1,
  begunImageUploadSchemaV1,
  normalizedImageUploadSchemaV1,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  detectWorkshopSourceImageMediaType,
  WORKSHOP_SOURCE_IMAGE_SIGNATURE_BYTE_LENGTH,
  type AttachedNormalizedImageV1,
  type NormalizedImageUploadV1,
  type WorkshopSourceImageMediaType,
} from '@daoyuan/domain/assets';

import {
  encoded,
  jsonRequest,
  mutationFailureError,
  requestEnvelope,
  WorkshopAuthoringValidationError,
  WorkshopAuthoringApiError,
} from './request';
import { DraftMutationRequestError } from '../state/draft-mutation-coordinator';
import { authoringMutationOutcome } from '../failures';
import { releaseFailedIntent } from './upload-intent';

/**
 * Early browser feedback from the size and the file's magic number only. The
 * Worker inspects the uploaded bytes authoritatively, dimensions included, so
 * the browser never decodes the image: a decoder that rejects a readable file
 * would otherwise block it before the server could look (#1208).
 * `File.type` comes from the file name or the picker (Android pickers can label
 * a PNG `.jpg`), so it is never trusted: the detected type is what the intent
 * and request declare.
 */
const validateSourceImageBeforeUpload = Effect.fn('editor.authoring.validate-source-image-before-upload')(function* (file: File) {
  if (file.size <= 0) return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_EMPTY'));
  if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_TOO_LARGE'));
  }
  const head = yield* portStep(() => file.slice(0, WORKSHOP_SOURCE_IMAGE_SIGNATURE_BYTE_LENGTH).arrayBuffer()).pipe(
    Effect.mapError((error) => (
      new WorkshopAuthoringValidationError('IMAGE_UNREADABLE', undefined, { cause: error })
    )),
  );
  const mediaType = detectWorkshopSourceImageMediaType(new Uint8Array(head));
  if (mediaType === null) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_CONTENT_UNSUPPORTED'));
  }
  return mediaType;
});

const NORMALIZE_UPLOAD: WorkshopRequestReport = { subsystem: 'assets', operation: 'normalize_upload' };

type NormalizeUploadFailure = Readonly<{
  error: DraftMutationRequestError | WorkshopAuthoringApiError;
  facts: WorkshopRequestFailureFacts;
}>;

/**
 * Uploads the image bytes with `XMLHttpRequest`, which reports upload progress
 * as `fetch` cannot, and files a failure as the request client does.
 */
function normalizeImageUpload(
  pathname: string,
  file: File,
  mediaType: WorkshopSourceImageMediaType,
  deadlineAt: string,
  onProgress: ((percentage: number) => void) | undefined,
  now: () => number,
): Effect.Effect<NormalizedImageUploadV1, unknown> {
  const remainingMs = new Date(deadlineAt).getTime() - now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    const expired = new WorkshopAuthoringApiError(
      410,
      'UPLOAD_INTENT_EXPIRED',
      'The image upload intent has expired',
      null,
      null,
      undefined,
      'not-sent',
    );
    noteWorkshopClientFailure(expired, workshopRequestFailureContext(expired, NORMALIZE_UPLOAD, {
      endpoint: pathname, status: null, code: expired.code, outcome: authoringMutationOutcome(expired),
    }));
    return Effect.fail(expired);
  }
  // Interrupting the upload aborts the request.
  return Effect.callback<NormalizedImageUploadV1, NormalizeUploadFailure>((resume) => {
    const resolve = (value: NormalizedImageUploadV1) => { resume(Effect.succeed(value)); };
    const reject = (
      error: NormalizeUploadFailure['error'],
      facts: WorkshopRequestFailureFacts = { status: null },
    ) => { resume(Effect.fail({ error, facts })); };
    const request = new XMLHttpRequest();
    request.open('POST', pathname);
    request.withCredentials = true;
    request.timeout = Math.max(1, Math.floor(remainingMs));
    request.responseType = 'json';
    request.setRequestHeader('Content-Type', mediaType);
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(100, (event.loaded / event.total) * 100));
      }
    });
    request.addEventListener('error', () => reject(new DraftMutationRequestError(
      "The image upload connection was interrupted. Aborting this upload.",
      true,
    )));
    request.addEventListener('abort', () => reject(new DraftMutationRequestError(
      "Image upload was interrupted. Aborting this upload.",
      true,
      null,
      null,
      { cause: new DOMException('The upload was aborted', 'AbortError') },
    )));
    request.addEventListener('timeout', () => reject(new DraftMutationRequestError(
      "Image upload exceeded the three-minute deadline. Aborting this upload.",
      true,
      null,
      null,
      { cause: new DOMException('The upload deadline passed', 'TimeoutError') },
    )));
    request.addEventListener('load', () => {
      // Both headers, like every other reader: the shared one wins, Workshop's original is the fallback.
      const headers = new Headers([FAILURE_ID_HEADER, LEGACY_WORKSHOP_FAILURE_ID_HEADER, RAY_ID_HEADER]
        .map((name): [string, string] => [name, request.getResponseHeader(name) ?? '']));
      const failureId = readFailureIdHeader(headers);
      const retryAfterMilliseconds = parseRetryAfterMilliseconds(request.getResponseHeader('Retry-After'));
      const answered = { status: request.status, failureId, requestId: readRayIdHeader(headers) };
      if (request.status >= 200 && request.status < 300) {
        // `responseType` json answers null for a body that is not JSON.
        if (request.response === null) {
          reject(new DraftMutationRequestError(
            "The server returned an unrecognized image response", true, failureId, null,
            undefined, request.status, 'response-not-json',
          ), answered);
          return;
        }
        const parsed = normalizedImageUploadSchemaV1.safeParse(request.response);
        if (!parsed.success) {
          reject(new DraftMutationRequestError(
            "The server returned an incompatible image response", true, failureId, null,
            { cause: parsed.error }, request.status, 'response-incompatible',
          ), answered);
          return;
        }
        onProgress?.(100);
        resolve(parsed.data);
        return;
      }
      const decoded = workshopDataErrorEnvelopeSchema.safeParse(request.response);
      const rejection = decoded.data?.data;
      reject(mutationFailureError(
        request.status,
        rejection?.code ?? 'SERVICE_UNAVAILABLE',
        rejection?.message ?? "The Workshop image service is temporarily unavailable",
        failureId,
        retryAfterMilliseconds,
        decoded.success ? undefined : { cause: decoded.error },
      ), { ...answered, code: rejection?.code });
    });
    request.send(file);
    return Effect.sync(() => { request.abort(); });
  }).pipe(Effect.catch(({ error, facts }) => Effect.suspend(() => {
    const known = { endpoint: pathname, ...facts, outcome: authoringMutationOutcome(error) };
    // A page that closes aborts its upload: that is named for a surface still open, and is no incident.
    if (readInterruption(error) === 'aborted') {
      noteWorkshopClientFailure(error, workshopRequestFailureContext(error, NORMALIZE_UPLOAD, known));
    } else {
      recordWorkshopRequestFailure(error, NORMALIZE_UPLOAD, known);
    }
    return Effect.fail(error);
  })));
}

type ImageUploadInput = Readonly<{
  file: File;
  draftId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
  onProgress?: (percentage: number) => void;
  /** The wall clock in milliseconds that the upload deadline is measured against. */
  now?: () => number;
}>;

type ImageUploadResult = Readonly<{
  normalized: NormalizedImageUploadV1['data'];
  attached: AttachedNormalizedImageV1['data'];
}>;

export function uploadAndAttachImage(input: ImageUploadInput): Promise<ImageUploadResult> {
  return runPromise(uploadAndAttach(input));
}

const uploadAndAttach = Effect.fn('editor.authoring.upload-and-attach-image')(function* (input: ImageUploadInput) {
  const mediaType = yield* validateSourceImageBeforeUpload(input.file);
  const clientRequestId = uuidV7();
  const begun = yield* portStep(() => requestEnvelope(
    '/workshop/api/assets/upload-intents',
    begunImageUploadSchemaV1,
    { subsystem: 'assets', operation: 'begin_upload' },
    jsonRequest('POST', {
      schemaVersion: 1,
      data: {
        draftId: input.draftId,
        clientRequestId,
        declaredByteLength: input.file.size,
        declaredMediaType: mediaType,
      },
    }),
  ));
  return yield* Effect.gen(function* () {
    const normalized = yield* normalizeImageUpload(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
      input.file,
      mediaType,
      begun.data.uploadDeadlineAt,
      input.onProgress,
      input.now ?? Date.now,
    );
    const attached = yield* portStep(() => requestEnvelope(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/attach`,
      attachedNormalizedImageSchemaV1,
      { subsystem: 'assets', operation: 'attach_image' },
      jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          draftId: input.draftId,
          expectedRevision: input.expectedRevision,
          operation: input.operation,
        },
      }),
    ));
    const result: ImageUploadResult = { normalized: normalized.data, attached: attached.data };
    return result;
  }).pipe(
    Effect.tapError(() => releaseFailedIntent(begun.data.uploadIntentId)),
  );
});
