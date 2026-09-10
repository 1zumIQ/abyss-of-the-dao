'use client';

import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';
import { readWorkshopFailureId, WORKSHOP_FAILURE_ID_HEADER } from '@/platform/observability/support';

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
} from '@/modules/assets/domain';

import {
  encoded,
  jsonRequest,
  requestEnvelope,
  WorkshopAuthoringValidationError,
  WorkshopAuthoringApiError,
} from './request';
import { DraftMutationRequestError } from '../state/draft-mutation-coordinator';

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
      throw new WorkshopAuthoringValidationError('图片文件不能为空。');
    }
    if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
      throw new WorkshopAuthoringValidationError('图片文件不能超过 10 MiB。');
    }
    throw new WorkshopAuthoringValidationError('仅支持 JPEG、PNG 或 WebP 图片。');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new WorkshopAuthoringValidationError(
      '无法读取图片尺寸，请选择有效的 JPEG、PNG 或 WebP 图片。',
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
        `图片宽高不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_EDGE} 像素。`,
      );
    }
    if (bitmap.width * bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
      throw new WorkshopAuthoringValidationError(
        `图片总像素不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS}。`,
      );
    }
    throw new WorkshopAuthoringValidationError('图片尺寸元数据不符合上传要求。');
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
      '图片上传连接中断，正在终止本次上传',
      true,
    )));
    request.addEventListener('abort', () => reject(new DraftMutationRequestError(
      '图片上传已中断，正在终止本次上传',
      true,
    )));
    request.addEventListener('timeout', () => reject(new DraftMutationRequestError(
      '图片上传超过三分钟期限，正在终止本次上传',
      true,
    )));
    request.addEventListener('load', () => {
      const failureId = readWorkshopFailureId(new Headers({
        [WORKSHOP_FAILURE_ID_HEADER]: request.getResponseHeader(WORKSHOP_FAILURE_ID_HEADER) ?? '',
      }));
      if (request.status >= 200 && request.status < 300) {
        const parsed = normalizedImageUploadSchemaV1.safeParse(request.response);
        if (!parsed.success) {
          reject(new DraftMutationRequestError('服务器返回了不兼容的图片响应', true, failureId));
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
        : 'Workshop 图片服务暂时不可用';
      if (request.status >= 500 && code !== 'NORMALIZATION_PROVIDER_UNAVAILABLE') {
        reject(new DraftMutationRequestError(message, true, failureId, code));
        return;
      }
      reject(new WorkshopAuthoringApiError(request.status, code, message, failureId));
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
  const begun = await requestEnvelope(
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
  );
  try {
    const normalized = await normalizeImageUpload(
      `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
      input.file,
      begun.data.uploadDeadlineAt,
      input.onProgress,
    );
    const attached = await requestEnvelope(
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
    );
    return { normalized: normalized.data, attached: attached.data };
  } catch (error) {
    await cancelImageUploadBestEffort(begun.data.uploadIntentId).catch(() => undefined);
    throw error;
  }
}
