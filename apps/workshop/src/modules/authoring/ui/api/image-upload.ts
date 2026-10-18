'use client';

import { upload } from '@vercel/blob/client';
import { v7 as uuidV7 } from 'uuid';

import {
  attachedNormalizedImageSchemaV2,
  begunImageUploadSchemaV2,
  normalizedImageUploadSchemaV2,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
  workshopSourceImageDeclarationSchema,
  workshopSourceImageMetadataSchema,
  type AttachedNormalizedImageV2,
  type NormalizedImageUploadV2,
  type WorkshopImageUploadPurpose,
} from '@/modules/assets/domain';

import {
  encoded,
  jsonRequest,
  requestEnvelope,
} from './request';

async function validateSourceImageBeforeUpload(file: File): Promise<void> {
  const declaration = workshopSourceImageDeclarationSchema.safeParse({
    byteLength: file.size,
    mimeType: file.type,
  });
  if (!declaration.success) {
    if (file.size <= 0) throw new TypeError('图片文件不能为空。');
    if (file.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
      throw new TypeError('图片文件不能超过 10 MiB。');
    }
    throw new TypeError('仅支持 JPEG、PNG 或 WebP 图片。');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new TypeError('无法读取图片尺寸，请选择有效的 JPEG、PNG 或 WebP 图片。');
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
      throw new TypeError(
        `图片宽高不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_EDGE} 像素。`,
      );
    }
    if (bitmap.width * bitmap.height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
      throw new TypeError(
        `图片总像素不能超过 ${WORKSHOP_SOURCE_IMAGE_MAX_PIXELS}。`,
      );
    }
    throw new TypeError('图片尺寸元数据不符合上传要求。');
  } finally {
    bitmap.close();
  }
}

export async function uploadAndAttachImage(input: Readonly<{
  file: File;
  draftId: string;
  expectedRevision: number;
  purpose: WorkshopImageUploadPurpose;
  operation:
    | Readonly<{ kind: 'create'; label: string; path: string }>
    | Readonly<{ kind: 'replace'; assetId: string }>;
  onProgress?: (percentage: number) => void;
}>): Promise<Readonly<{
  normalized: NormalizedImageUploadV2['data'];
  attached: AttachedNormalizedImageV2['data'];
}>> {
  await validateSourceImageBeforeUpload(input.file);
  const clientRequestId = uuidV7();
  const begun = await requestEnvelope(
    '/workshop/api/assets/upload-intents',
    begunImageUploadSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: {
        draftId: input.draftId,
        clientRequestId,
        declaredByteLength: input.file.size,
        purpose: input.purpose,
      },
    }),
  );
  await upload(begun.data.serverChosenUploadPathname, input.file, {
    access: 'private',
    contentType: input.file.type,
    handleUploadUrl: '/workshop/api/assets/uploads',
    clientPayload: begun.data.uploadIntentId,
    multipart: false,
    onUploadProgress: ({ percentage }) => input.onProgress?.(percentage),
  });
  const normalized = await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/normalize`,
    normalizedImageUploadSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: { uploadIntentId: begun.data.uploadIntentId },
    }),
  );
  const attached = await requestEnvelope(
    `/workshop/api/assets/upload-intents/${encoded(begun.data.uploadIntentId)}/attach`,
    attachedNormalizedImageSchemaV2,
    jsonRequest('POST', {
      schemaVersion: 2,
      data: {
        draftId: input.draftId,
        uploadIntentId: begun.data.uploadIntentId,
        expectedRevision: input.expectedRevision,
        operation: input.operation,
      },
    }),
  );
  return { normalized: normalized.data, attached: attached.data };
}
