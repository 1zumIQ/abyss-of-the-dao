'use client';
import * as Effect from 'effect/Effect';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  FAILURE_ID_HEADER,
  LEGACY_WORKSHOP_FAILURE_ID_HEADER,
  readFailureIdHeader,
} from '@daoyuan/monitoring/failure-reference';

import {
  attachedNormalizedImageSchemaV1,
  begunImageUploadSchemaV1,
  cancelledImageUploadSchemaV1,
  normalizedImageUploadSchemaV1,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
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
import { recordImageUploadFailureStep } from './image-upload-step';
import { requestWithin } from './request-deadline';

const UPLOAD_CANCELLATION_DEADLINE = '1500 millis';

const imageUploadErrorSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

function cancelImageUploadBestEffort(uploadIntentId: string): Effect.Effect<void, unknown> {
  return requestWithin(UPLOAD_CANCELLATION_DEADLINE, (signal) => requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(uploadIntentId)}/cancel`,
    cancelledImageUploadSchemaV1,
    {
      ...jsonRequest('POST', {
        schemaVersion: 1,
        data: {},
      }),
      keepalive: true,
      signal,
    },
  ));
}

/**
 * Early browser feedback; the Worker inspects the uploaded bytes authoritatively.
 * Returns the media type read from the file's magic number. `File.type` comes
 * from the file name or the picker (Android pickers can label a PNG `.jpg`), so
 * it is never trusted: the detected type is what the intent and request declare.
 */
const validateSourceImageBeforeUpload = Effect.fn('editor.authoring.validate-source-image-before-upload')(function* (file: File) {
  if (file.size <= 0) return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_EMPTY'));
  if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_TOO_LARGE'));
  }
  const head = yield* portStep(() => file.slice(0, WORKSHOP_SOURCE_IMAGE_SIGNATURE_BYTE_LENGTH).arrayBuffer()).pipe(
    Effect.mapError((error) => (
      new WorkshopAuthoringValidationError('IMAGE_DIMENSIONS_UNREADABLE', undefined, { cause: error })
    )),
  );
  const mediaType = detectWorkshopSourceImageMediaType(new Uint8Array(head));
  if (mediaType === null) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_CONTENT_UNSUPPORTED'));
  }
  const bitmap = yield* portStep(() => createImageBitmap(file)).pipe(Effect.mapError((error) => (
    new WorkshopAuthoringValidationError('IMAGE_DIMENSIONS_UNREADABLE', undefined, { cause: error })
  )));
  const { width, height } = bitmap;
  bitmap.close();
  if (width > WORKSHOP_SOURCE_IMAGE_MAX_EDGE || height > WORKSHOP_SOURCE_IMAGE_MAX_EDGE) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_EDGE_TOO_LARGE'));
  }
  if (width * height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
    return yield* Effect.fail(new WorkshopAuthoringValidationError('IMAGE_PIXEL_COUNT_TOO_LARGE'));
  }
  return mediaType;
});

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
    return Effect.fail(new WorkshopAuthoringApiError(
      410,
      'UPLOAD_INTENT_EXPIRED',
      'The image upload intent has expired',
      null,
      null,
      undefined,
      'not-sent',
    ));
  }
  // Interrupting the upload aborts the request.
  return Effect.callback<NormalizedImageUploadV1, unknown>((resume) => {
    const resolve = (value: NormalizedImageUploadV1) => { resume(Effect.succeed(value)); };
    const reject = (error: unknown) => { resume(Effect.fail(error)); };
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
    )));
    request.addEventListener('timeout', () => reject(new DraftMutationRequestError(
      "Image upload exceeded the three-minute deadline. Aborting this upload.",
      true,
    )));
    request.addEventListener('load', () => {
      // Both headers, like every other reader: the shared one wins, Workshop's original is the fallback.
      const failureId = readFailureIdHeader(new Headers({
        [FAILURE_ID_HEADER]: request.getResponseHeader(FAILURE_ID_HEADER) ?? '',
        [LEGACY_WORKSHOP_FAILURE_ID_HEADER]: request.getResponseHeader(LEGACY_WORKSHOP_FAILURE_ID_HEADER) ?? '',
      }));
      if (request.status >= 200 && request.status < 300) {
        const parsed = normalizedImageUploadSchemaV1.safeParse(request.response);
        if (!parsed.success) {
          reject(new DraftMutationRequestError("The server returned an incompatible image response", true, failureId, null, undefined, request.status, 'result'));
          return;
        }
        onProgress?.(100);
        resolve(parsed.data);
        return;
      }
      const error = imageUploadErrorSchema.safeParse(request.response);
      const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
      const message = error.success
        ? error.data.data.message
        : "The Workshop image service is temporarily unavailable";
      reject(mutationFailureError(request.status, code, message, failureId));
    });
    request.send(file);
    return Effect.sync(() => { request.abort(); });
  });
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
  const begun = yield* recordImageUploadFailureStep('begin_image_upload', portStep(() => requestEnvelope(
    '/workshop/api/assets/upload-intents',
    begunImageUploadSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: {
        draftId: input.draftId,
        clientRequestId,
        declaredByteLength: input.file.size,
        declaredMediaType: mediaType,
      },
    }),
  )));
  return yield* Effect.gen(function* () {
    const normalized = yield* recordImageUploadFailureStep('normalize_image_upload', Effect.suspend(() => normalizeImageUpload(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
      input.file,
      mediaType,
      begun.data.uploadDeadlineAt,
      input.onProgress,
      input.now ?? Date.now,
    )));
    const attached = yield* recordImageUploadFailureStep('attach_image_upload', portStep(() => requestEnvelope(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/attach`,
      attachedNormalizedImageSchemaV1,
      jsonRequest('POST', {
        schemaVersion: 1,
        data: {
          draftId: input.draftId,
          expectedRevision: input.expectedRevision,
          operation: input.operation,
        },
      }),
    )));
    const result: ImageUploadResult = { normalized: normalized.data, attached: attached.data };
    return result;
  }).pipe(
    // Cancelling frees the reservation early; a failed cancellation leaves the
    // intent to expire on the server, and the caller reports the upload failure.
    Effect.tapError(() => cancelImageUploadBestEffort(begun.data.uploadIntentId).pipe(Effect.ignore)),
  );
});
