'use client';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';
import { readWorkshopFailureId, WORKSHOP_FAILURE_ID_HEADER } from '@daoyuan/workshop-observability/support';

import {
  attachedNormalizedImageSchemaV1,
  begunImageUploadSchemaV1,
  cancelledImageUploadSchemaV1,
  normalizedImageUploadSchemaV1,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  workshopSourceImageDeclarationSchema,
  workshopSourceImageMetadataSchema,
  type AttachedNormalizedImageV1,
  type NormalizedImageUploadV1,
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

const UPLOAD_CANCELLATION_DEADLINE_MS = 1_500;

const imageUploadErrorSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

async function cancelImageUploadBestEffort(uploadIntentId: string): Promise<void> {
  await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(uploadIntentId)}/cancel`,
    cancelledImageUploadSchemaV1,
    {
      ...jsonRequest('POST', {
        schemaVersion: 1,
        data: {},
      }),
      keepalive: true,
      signal: AbortSignal.timeout(UPLOAD_CANCELLATION_DEADLINE_MS),
    },
  );
}

async function validateSourceImageBeforeUpload(file: File): Promise<void> {
  const declaration = workshopSourceImageDeclarationSchema.safeParse({
    byteLength: file.size,
    mimeType: file.type,
  });
  if (!declaration.success) {
    if (file.size <= 0) {
      throw new WorkshopAuthoringValidationError("The image file must not be empty.");
    }
    if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
      throw new WorkshopAuthoringValidationError("The image file must not exceed 10 MiB.");
    }
    throw new WorkshopAuthoringValidationError("Only JPEG, PNG, and WebP images are supported.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new WorkshopAuthoringValidationError(
      "The image dimensions could not be read. Select a valid JPEG, PNG, or WebP image.",
    );
  }
  try {
    const metadata = workshopSourceImageMetadataSchema.safeParse({
      ...declaration.data,
      width: bitmap.width,
      height: bitmap.height,
    });
    if (metadata.success) return;
    if (
      bitmap.width > WORKSHOP_SOURCE_IMAGE_MAX_EDGE
      || bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_EDGE
    ) {
      throw new WorkshopAuthoringValidationError(
        `Image width and height must not exceed ${WORKSHOP_SOURCE_IMAGE_MAX_EDGE} pixels.`,
      );
    }
    if (bitmap.width * bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
      throw new WorkshopAuthoringValidationError(
        `The image must not exceed ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS} total pixels.`,
      );
    }
    throw new WorkshopAuthoringValidationError("Image dimension metadata does not meet upload requirements.");
  } finally {
    bitmap.close();
  }
}

function normalizeImageUpload(
  pathname: string,
  file: File,
  deadlineAt: string,
  onProgress: ((percentage: number) => void) | undefined,
): Promise<NormalizedImageUploadV1> {
  const remainingMs = new Date(deadlineAt).getTime() - Date.now();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return Promise.reject(new WorkshopAuthoringApiError(
      410,
      'UPLOAD_INTENT_EXPIRED',
      'The image upload intent has expired',
      null,
      null,
      undefined,
      'not-sent',
    ));
  }
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', pathname);
    request.withCredentials = true;
    request.timeout = Math.max(1, Math.floor(remainingMs));
    request.responseType = 'json';
    request.setRequestHeader('Content-Type', file.type);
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
      const failureId = readWorkshopFailureId(new Headers({
        [WORKSHOP_FAILURE_ID_HEADER]: request.getResponseHeader(WORKSHOP_FAILURE_ID_HEADER) ?? '',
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
  });
}

export async function uploadAndAttachImage(input: Readonly<{
  file: File;
  draftId: string;
  expectedRevision: number;
  operation:
    | Readonly<{ kind: 'create'; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
  onProgress?: (percentage: number) => void;
}>): Promise<Readonly<{
  normalized: NormalizedImageUploadV1['data'];
  attached: AttachedNormalizedImageV1['data'];
}>> {
  await validateSourceImageBeforeUpload(input.file);
  const clientRequestId = uuidV7();
  const begun = await recordImageUploadFailureStep('begin_image_upload', () => requestEnvelope(
    '/workshop/api/assets/upload-intents',
    begunImageUploadSchemaV1,
    jsonRequest('POST', {
      schemaVersion: 1,
      data: {
        draftId: input.draftId,
        clientRequestId,
        declaredByteLength: input.file.size,
        declaredMediaType: input.file.type,
      },
    }),
  ));
  try {
    const normalized = await recordImageUploadFailureStep('normalize_image_upload', () => normalizeImageUpload(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
      input.file,
      begun.data.uploadDeadlineAt,
      input.onProgress,
    ));
    const attached = await recordImageUploadFailureStep('attach_image_upload', () => requestEnvelope(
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
    ));
    return { normalized: normalized.data, attached: attached.data };
  } catch (error) {
    await cancelImageUploadBestEffort(begun.data.uploadIntentId).catch(() => undefined);
    throw error;
  }
}
