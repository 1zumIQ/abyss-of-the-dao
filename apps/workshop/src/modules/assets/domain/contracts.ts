import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  displayLabelSchema,
  normalizedTextSchema,
  sha256Schema,
} from '@/modules/content/domain';

export const WorkshopImageProtocolSchemaVersion = 1 as const;

export const WORKSHOP_RAW_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const WORKSHOP_SOURCE_IMAGE_MAX_PIXELS = 40_000_000;
export const WORKSHOP_SOURCE_IMAGE_MAX_EDGE = 8_192;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE = 4_096;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
export const WORKSHOP_RELEASE_MAX_IMAGE_COUNT = 100;
export const WORKSHOP_RELEASE_MAX_IMAGE_BYTES = 100 * 1024 * 1024;
export const WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES = 128 * 1024 * 1024;

export const WORKSHOP_IMAGE_NORMALIZER_VERSIONS = [
  'sharp-static-webp-v1',
  'sharp-static-lossless-webp-v2',
] as const;
export const WORKSHOP_IMAGE_NORMALIZER_VERSION =
  'sharp-static-lossless-webp-v2' as const;
export const WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE = 'image/webp' as const;

export const WORKSHOP_IMAGE_NORMALIZER_OPTIONS = Object.freeze({
  autoOrient: true,
  resize: Object.freeze({
    width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
    height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
    fit: 'inside' as const,
    kernel: 'lanczos3' as const,
    withoutEnlargement: true,
    fastShrinkOnLoad: true,
  }),
  webp: Object.freeze({
    effort: 6,
    lossless: true,
  }),
});

export const WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const workshopSourceImageMediaTypeSchema = z.enum(
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
);
export const workshopImageNormalizerVersionSchema = z.enum(
  WORKSHOP_IMAGE_NORMALIZER_VERSIONS,
);

export const workshopImageUploadIntentIdSchema = z.uuidv7();
export const workshopImageUploadClientRequestIdSchema = z.uuidv7();
export const workshopPrivateImageObjectIdSchema = z.uuidv7();

export const workshopImageUploadStatusSchema = z.enum([
  'reserved',
  'uploaded',
  'processing',
  'ready',
  'attached',
  'failed',
  'expired',
]);

export const beginImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    clientRequestId: workshopImageUploadClientRequestIdSchema,
    declaredByteLength: z.number()
      .int()
      .positive()
      .max(WORKSHOP_RAW_IMAGE_MAX_BYTES)
      .safe(),
  }),
);

export const normalizeImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
  }),
);

const attachNormalizedImageOperationSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('create'),
    label: displayLabelSchema,
    path: assetPathSchemaV1,
  }),
  z.object({
    kind: z.literal('replace'),
    assetId: assetIdSchema,
  }),
]);

export const attachNormalizedImageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    uploadIntentId: workshopImageUploadIntentIdSchema,
    expectedRevision: z.number().int().nonnegative().safe(),
    operation: attachNormalizedImageOperationSchemaV1,
  }),
);

export const getPrivateImagePreviewCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    privateObjectId: workshopPrivateImageObjectIdSchema,
  }),
);

/**
 * Author-facing previews are addressed only by the identities already present in
 * the editor URL. The server resolves private and inherited release storage
 * details after re-authorizing the Draft on every request.
 */
export const getDraftAssetPreviewCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    assetId: assetIdSchema,
  }),
);

const begunImageUploadDataSchemaV1 = z.object({
  uploadIntentId: workshopImageUploadIntentIdSchema,
  serverChosenUploadPathname: z.string().max(240),
  status: z.literal('reserved'),
  expiresAt: z.iso.datetime({ offset: true }),
  maximumSizeInBytes: z.number()
    .int()
    .positive()
    .max(WORKSHOP_RAW_IMAGE_MAX_BYTES)
    .safe(),
  allowedMediaTypes: z.tuple([
    z.literal('image/jpeg'),
    z.literal('image/png'),
    z.literal('image/webp'),
  ]),
}).superRefine((result, context) => {
  if (result.serverChosenUploadPathname !== `quarantine/${result.uploadIntentId}/source`) {
    context.addIssue({
      code: 'custom',
      path: ['serverChosenUploadPathname'],
      message: 'Upload pathname must be the server-owned quarantine path for this intent',
    });
  }
});

export const begunImageUploadSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  begunImageUploadDataSchemaV1,
);

export const normalizedImageUploadSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('ready'),
    normalizerVersion: workshopImageNormalizerVersionSchema,
    mimeType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
    width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    byteLength: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
  }),
);

export const attachedNormalizedImageSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    assetId: assetIdSchema,
    revision: z.number().int().positive().safe(),
    status: z.literal('attached'),
  }),
);

export const privateImagePreviewMetadataSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    status: z.literal('ready'),
    mimeType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
    width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    byteLength: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
  }),
);

export const normalizedPrivateImageMetadataSchemaV1 = z.strictObject({
  normalizerVersion: workshopImageNormalizerVersionSchema,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  mimeType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
  width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
  height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
  byteLength: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
}).superRefine((metadata, context) => {
  if (metadata.blobId !== `sha256:${metadata.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'blobId must be derived from the normalized image SHA-256',
    });
  }
});

export const workshopImageErrorCodeSchema = z.enum([
  'UPLOAD_INTENT_NOT_FOUND',
  'UPLOAD_INTENT_EXPIRED',
  'UPLOAD_INTENT_STATE_CONFLICT',
  'UPLOAD_DECLARED_SIZE_MISMATCH',
  'PRIVATE_BLOB_QUOTA_EXCEEDED',
  'QUARANTINE_OBJECT_NOT_FOUND',
  'SOURCE_SIZE_EXCEEDED',
  'SOURCE_MEDIA_TYPE_UNSUPPORTED',
  'SOURCE_MEDIA_TYPE_MISMATCH',
  'SOURCE_ANIMATION_NOT_ALLOWED',
  'SOURCE_DIMENSIONS_INVALID',
  'SOURCE_PIXEL_LIMIT_EXCEEDED',
  'SOURCE_EDGE_LIMIT_EXCEEDED',
  'SOURCE_DECODE_FAILED',
  'NORMALIZED_SIZE_EXCEEDED',
  'NORMALIZATION_FAILED',
  'PRIVATE_IMAGE_NOT_FOUND',
  'PRIVATE_IMAGE_NOT_AVAILABLE',
  'ASSET_NOT_FOUND',
  'ASSET_PATH_CONFLICT',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
]);

export const workshopImageErrorSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    code: workshopImageErrorCodeSchema,
    message: normalizedTextSchema.min(1).max(512),
  }),
);

export type WorkshopSourceImageMediaType = z.infer<
  typeof workshopSourceImageMediaTypeSchema
>;
export type WorkshopImageUploadStatus = z.infer<typeof workshopImageUploadStatusSchema>;
export type BeginImageUploadCommandV1 = z.infer<typeof beginImageUploadCommandSchemaV1>;
export type NormalizeImageUploadCommandV1 = z.infer<
  typeof normalizeImageUploadCommandSchemaV1
>;
export type AttachNormalizedImageCommandV1 = z.infer<
  typeof attachNormalizedImageCommandSchemaV1
>;
export type GetPrivateImagePreviewCommandV1 = z.infer<
  typeof getPrivateImagePreviewCommandSchemaV1
>;
export type GetDraftAssetPreviewCommandV1 = z.infer<
  typeof getDraftAssetPreviewCommandSchemaV1
>;
export type BegunImageUploadV1 = z.infer<typeof begunImageUploadSchemaV1>;
export type NormalizedImageUploadV1 = z.infer<typeof normalizedImageUploadSchemaV1>;
export type AttachedNormalizedImageV1 = z.infer<typeof attachedNormalizedImageSchemaV1>;
export type PrivateImagePreviewMetadataV1 = z.infer<
  typeof privateImagePreviewMetadataSchemaV1
>;
export type NormalizedPrivateImageMetadataV1 = z.infer<
  typeof normalizedPrivateImageMetadataSchemaV1
>;
export type WorkshopImageErrorCode = z.infer<typeof workshopImageErrorCodeSchema>;

export class WorkshopImageError extends Error {
  constructor(
    readonly code: WorkshopImageErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopImageError';
  }
}
