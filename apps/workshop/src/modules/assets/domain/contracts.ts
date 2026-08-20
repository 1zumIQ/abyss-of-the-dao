import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-root-policy';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  assetPathSchemaV1,
  blobIdSchema,
  displayLabelSchema,
  normalizedTextSchema,
  sha256Schema,
} from '@/modules/content/domain';

export const WorkshopImageProtocolSchemaVersionV1 = 1 as const;
export const WorkshopImageProtocolSchemaVersion = 3 as const;

export const WORKSHOP_RAW_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const WORKSHOP_SOURCE_IMAGE_MAX_PIXELS = 40_000_000;
export const WORKSHOP_SOURCE_IMAGE_MAX_EDGE = 8_192;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE =
  WORKSHOP_DYMOD_LIMITS.imageMaxEdge;
export const WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES =
  WORKSHOP_DYMOD_LIMITS.imageBytes;
export const WORKSHOP_IMAGE_NORMALIZATION_GLOBAL_CONCURRENCY = 2;
export const WORKSHOP_IMAGE_NORMALIZATION_ACCOUNT_CONCURRENCY = 1;
export const WORKSHOP_IMAGE_LQIP_MAX_EDGE = 10;
export const WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH = 2_048;
export const WORKSHOP_RELEASE_MAX_IMAGE_COUNT =
  WORKSHOP_DYMOD_LIMITS.imageCount;
export const WORKSHOP_RELEASE_MAX_IMAGE_BYTES =
  WORKSHOP_DYMOD_LIMITS.releaseImageBytes;
export const WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES = 128 * 1024 * 1024;

export const WORKSHOP_IMAGE_NORMALIZER_VERSIONS = [
  'static-lossless-webp-v3',
] as const;
export const WORKSHOP_IMAGE_NORMALIZER_VERSION =
  'static-lossless-webp-v3' as const;
export const WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE = 'image/webp' as const;
export const WORKSHOP_COVER_ASSET_PATH = WORKSHOP_DYMOD_COVER_ASSET_PATH;

const WORKSHOP_IMAGE_RESIZE_OPTIONS = Object.freeze({
  width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
  fit: 'inside' as const,
  kernel: 'lanczos3' as const,
  withoutEnlargement: true,
  fastShrinkOnLoad: true,
});

/**
 * Provider-neutral semantic contract for every current Workshop image.
 * Adapters translate this profile to their native encoder APIs and must verify
 * the returned bytes independently.
 */
export const WORKSHOP_IMAGE_NORMALIZATION_PROFILE = Object.freeze({
  version: WORKSHOP_IMAGE_NORMALIZER_VERSION,
  autoOrient: true,
  resize: WORKSHOP_IMAGE_RESIZE_OPTIONS,
  output: Object.freeze({
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    animated: false,
    lossless: true,
  }),
  lqip: Object.freeze({
    maxEdge: WORKSHOP_IMAGE_LQIP_MAX_EDGE,
    maxDataUrlLength: WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH,
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    animated: false,
  }),
});

export const WORKSHOP_IMAGE_NORMALIZER_OPTIONS = Object.freeze({
  autoOrient: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.autoOrient,
  resize: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.resize,
  webp: Object.freeze({
    effort: 6,
    lossless: WORKSHOP_IMAGE_NORMALIZATION_PROFILE.output.lossless,
  }),
});

export const WORKSHOP_IMAGE_LQIP_OPTIONS = Object.freeze({
  resize: Object.freeze({
    width: WORKSHOP_IMAGE_LQIP_MAX_EDGE,
    height: WORKSHOP_IMAGE_LQIP_MAX_EDGE,
    fit: 'inside' as const,
    kernel: 'lanczos3' as const,
    withoutEnlargement: true,
    fastShrinkOnLoad: true,
  }),
  webp: Object.freeze({
    effort: 6,
    quality: 70,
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

export const workshopSourceImageDeclarationSchema = z.object({
  mimeType: workshopSourceImageMediaTypeSchema,
  byteLength: z.number()
    .int()
    .positive()
    .max(WORKSHOP_RAW_IMAGE_MAX_BYTES)
    .safe(),
});

export const workshopSourceImageMetadataSchema =
  workshopSourceImageDeclarationSchema.extend({
    width: z.number().int().positive().max(WORKSHOP_SOURCE_IMAGE_MAX_EDGE).safe(),
    height: z.number().int().positive().max(WORKSHOP_SOURCE_IMAGE_MAX_EDGE).safe(),
  }).superRefine((metadata, context) => {
    if (metadata.width * metadata.height > WORKSHOP_SOURCE_IMAGE_MAX_PIXELS) {
      context.addIssue({
        code: 'custom',
        path: ['width'],
        message: 'Source image pixel count exceeds the Workshop limit',
      });
    }
  });

export const workshopImageNormalizerVersionSchema = z.enum(
  WORKSHOP_IMAGE_NORMALIZER_VERSIONS,
);
export const workshopImageBlurDataUrlSchema = z.string()
  .max(WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH)
  .regex(
    /^data:image\/webp;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
    'Image blurDataURL must be a Base64-encoded WebP data URL',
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

const beginImageUploadCommandDataSchemaV3 = z.object({
  draftId: z.uuidv7(),
  clientRequestId: workshopImageUploadClientRequestIdSchema,
  declaredByteLength: z.number()
    .int()
    .positive()
    .max(WORKSHOP_RAW_IMAGE_MAX_BYTES)
    .safe(),
  declaredMediaType: workshopSourceImageMediaTypeSchema.optional(),
});

export const beginImageUploadCommandSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  beginImageUploadCommandDataSchemaV3,
);

export const beginImageUploadCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopImageProtocolSchemaVersion,
  dataSchema: beginImageUploadCommandDataSchemaV3,
  persistedSchema: beginImageUploadCommandSchemaV3,
  migrate: (persisted) => persisted.data,
});

const normalizeImageUploadCommandDataSchemaV3 = z.object({
  uploadIntentId: workshopImageUploadIntentIdSchema,
});

export const normalizeImageUploadCommandSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  normalizeImageUploadCommandDataSchemaV3,
);

export const normalizeImageUploadCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopImageProtocolSchemaVersion,
  dataSchema: normalizeImageUploadCommandDataSchemaV3,
  persistedSchema: normalizeImageUploadCommandSchemaV3,
  migrate: (persisted) => persisted.data,
});

export const cancelImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersionV1,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
  }),
);

const attachNormalizedImageOperationSchema = z.discriminatedUnion('kind', [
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

export const attachNormalizedImageCommandSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    uploadIntentId: workshopImageUploadIntentIdSchema,
    expectedRevision: z.number().int().nonnegative().safe(),
    operation: attachNormalizedImageOperationSchema,
  }),
);

export const attachNormalizedImageCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopImageProtocolSchemaVersion,
  dataSchema: attachNormalizedImageCommandSchemaV3.shape.data,
  persistedSchema: attachNormalizedImageCommandSchemaV3,
  migrate: (persisted) => persisted.data,
});

export const getPrivateImagePreviewCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersionV1,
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
  WorkshopImageProtocolSchemaVersionV1,
  z.object({
    draftId: z.uuidv7(),
    assetId: assetIdSchema,
  }),
);

const begunImageUploadDataShape = {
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
};

function validateBegunImageUploadPathname(
  result: Readonly<{ uploadIntentId: string; serverChosenUploadPathname: string }>,
  context: z.RefinementCtx,
): void {
  if (result.serverChosenUploadPathname !== `quarantine/${result.uploadIntentId}/source`) {
    context.addIssue({
      code: 'custom',
      path: ['serverChosenUploadPathname'],
      message: 'Upload pathname must be the server-owned quarantine path for this intent',
    });
  }
}

const begunImageUploadDataSchemaV3 = z.object({
  ...begunImageUploadDataShape,
  uploadGrant: z.string().min(1).max(16_384).optional(),
}).superRefine(validateBegunImageUploadPathname);

export const begunImageUploadSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  begunImageUploadDataSchemaV3,
);

export const cancelledImageUploadSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersionV1,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('cancellation_requested'),
    reservationReleaseAfter: z.iso.datetime({ offset: true }),
  }),
);

export const normalizedImageUploadSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('ready'),
    normalizerVersion: workshopImageNormalizerVersionSchema,
    mimeType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
    width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
    byteLength: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
    blurDataURL: workshopImageBlurDataUrlSchema,
  }),
);

export const attachedNormalizedImageSchemaV3 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    assetId: assetIdSchema,
    revision: z.number().int().positive().safe(),
    status: z.literal('attached'),
  }),
);

export const privateImagePreviewMetadataSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersionV1,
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

export const normalizedPrivateImageMetadataSchemaV2 = z.strictObject({
  normalizerVersion: workshopImageNormalizerVersionSchema,
  blobId: blobIdSchema,
  sha256: sha256Schema,
  mimeType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
  width: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
  height: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE),
  byteLength: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES),
  blurDataURL: workshopImageBlurDataUrlSchema,
}).superRefine((metadata, context) => {
  if (metadata.blobId !== `sha256:${metadata.sha256}`) {
    context.addIssue({
      code: 'custom',
      path: ['blobId'],
      message: 'blobId must be derived from the normalized image SHA-256',
    });
  }
});

export const normalizedPrivateImageMetadataSchema =
  normalizedPrivateImageMetadataSchemaV2;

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
  'NORMALIZATION_CAPACITY_EXCEEDED',
  'NORMALIZATION_FAILED',
  'PRIVATE_IMAGE_NOT_FOUND',
  'PRIVATE_IMAGE_NOT_AVAILABLE',
  'ASSET_NOT_FOUND',
  'ASSET_PATH_CONFLICT',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
]);

export const workshopImageErrorSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersionV1,
  z.object({
    code: workshopImageErrorCodeSchema,
    message: normalizedTextSchema.min(1).max(512),
  }),
);

export type WorkshopSourceImageMediaType = z.infer<
  typeof workshopSourceImageMediaTypeSchema
>;
export type WorkshopSourceImageMetadata = z.infer<
  typeof workshopSourceImageMetadataSchema
>;
export type WorkshopImageUploadStatus = z.infer<typeof workshopImageUploadStatusSchema>;
export type BeginImageUploadCommandV3 = z.infer<typeof beginImageUploadCommandSchemaV3>;
export type BeginImageUploadCommand = z.infer<typeof beginImageUploadCommandCodec.currentSchema>;
export type NormalizeImageUploadCommandV3 = z.infer<
  typeof normalizeImageUploadCommandSchemaV3
>;
export type CancelImageUploadCommandV1 = z.infer<typeof cancelImageUploadCommandSchemaV1>;
export type AttachNormalizedImageCommandV3 = z.infer<
  typeof attachNormalizedImageCommandSchemaV3
>;
export type GetPrivateImagePreviewCommandV1 = z.infer<
  typeof getPrivateImagePreviewCommandSchemaV1
>;
export type GetDraftAssetPreviewCommandV1 = z.infer<
  typeof getDraftAssetPreviewCommandSchemaV1
>;
export type BegunImageUploadV3 = z.infer<typeof begunImageUploadSchemaV3>;
export type CancelledImageUploadV1 = z.infer<typeof cancelledImageUploadSchemaV1>;
export type NormalizedImageUploadV3 = z.infer<typeof normalizedImageUploadSchemaV3>;
export type AttachedNormalizedImageV3 = z.infer<typeof attachedNormalizedImageSchemaV3>;
export type PrivateImagePreviewMetadataV1 = z.infer<
  typeof privateImagePreviewMetadataSchemaV1
>;
export type NormalizedPrivateImageMetadataV1 = z.infer<
  typeof normalizedPrivateImageMetadataSchemaV1
>;
export type NormalizedPrivateImageMetadataV2 = z.infer<
  typeof normalizedPrivateImageMetadataSchemaV2
>;
export type NormalizedPrivateImageMetadata = NormalizedPrivateImageMetadataV2;
export type WorkshopImageErrorCode = z.infer<typeof workshopImageErrorCodeSchema>;

export function sameNormalizedPrivateImageMetadata(
  expected: NormalizedPrivateImageMetadata,
  actual: NormalizedPrivateImageMetadata,
): boolean {
  return expected.normalizerVersion === actual.normalizerVersion
    && expected.blobId === actual.blobId
    && expected.sha256 === actual.sha256
    && expected.mimeType === actual.mimeType
    && expected.width === actual.width
    && expected.height === actual.height
    && expected.byteLength === actual.byteLength
    && expected.blurDataURL === actual.blurDataURL;
}

const workshopImageErrorIdentities = new WeakSet<object>();

export class WorkshopImageError extends Error {
  constructor(
    readonly code: WorkshopImageErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopImageError';
    workshopImageErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopImageError(
  error: unknown,
): error is WorkshopImageError {
  return typeof error === 'object'
    && error !== null
    && workshopImageErrorIdentities.has(error);
}
