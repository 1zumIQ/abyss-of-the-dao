import {
  WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodImageNormalizerVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-root-policy';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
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

export const WorkshopImageProtocolSchemaVersion = 1 as const;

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
export const WORKSHOP_IMAGE_BLUR_DATA_URL_MAX_LENGTH =
  WORKSHOP_DYMOD_LIMITS.imageBlurDataURLChars;
export const WORKSHOP_RELEASE_MAX_IMAGE_COUNT =
  WORKSHOP_DYMOD_LIMITS.imageCount;
export const WORKSHOP_RELEASE_MAX_IMAGE_BYTES =
  WORKSHOP_DYMOD_LIMITS.releaseImageBytes;
export const WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES = 128 * 1024 * 1024;

export const WORKSHOP_IMAGE_NORMALIZER_VERSIONS = [
  WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION,
] as const;
export const WORKSHOP_IMAGE_NORMALIZER_VERSION =
  WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION;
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

export const workshopImageNormalizerVersionSchema =
  workshopDymodImageNormalizerVersionSchemaV1;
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

const beginImageUploadCommandDataSchemaV1 = z.object({
  draftId: z.uuidv7(),
  clientRequestId: workshopImageUploadClientRequestIdSchema,
  declaredByteLength: z.number()
    .int()
    .positive()
    .max(WORKSHOP_RAW_IMAGE_MAX_BYTES)
    .safe(),
  declaredMediaType: workshopSourceImageMediaTypeSchema,
});

export const beginImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  beginImageUploadCommandDataSchemaV1,
);

export const beginImageUploadCommandCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopImageProtocolSchemaVersion,
  dataSchema: beginImageUploadCommandDataSchemaV1,
});

const normalizeImageUploadCommandDataSchemaV1 = z.object({
  uploadIntentId: workshopImageUploadIntentIdSchema,
});

export const normalizeImageUploadBodySchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({}),
);

export const normalizeImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  normalizeImageUploadCommandDataSchemaV1,
);

export const cancelImageUploadCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
  }),
);

export const cancelImageUploadBodySchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({}),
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

const attachNormalizedImageBodyDataSchemaV1 = z.object({
  draftId: z.uuidv7(),
  expectedRevision: z.number().int().nonnegative().safe(),
  operation: attachNormalizedImageOperationSchema,
});

export const attachNormalizedImageBodySchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  attachNormalizedImageBodyDataSchemaV1,
);

export const attachNormalizedImageCommandSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  attachNormalizedImageBodyDataSchemaV1.extend({
    uploadIntentId: workshopImageUploadIntentIdSchema,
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

const begunImageUploadDataSchemaV1 = z.object({
  ...begunImageUploadDataShape,
  uploadGrant: z.string().min(1).max(16_384),
}).superRefine(validateBegunImageUploadPathname);

export const begunImageUploadSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  begunImageUploadDataSchemaV1,
);

export const cancelledImageUploadSchemaV1 = createEnvelopeSchema(
  WorkshopImageProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('cancellation_requested'),
    reservationReleaseAfter: z.iso.datetime({ offset: true }),
  }),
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
    blurDataURL: workshopImageBlurDataUrlSchema,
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
  'NORMALIZATION_PROVIDER_UNAVAILABLE',
  'PRIVATE_IMAGE_NOT_FOUND',
  'PRIVATE_IMAGE_NOT_AVAILABLE',
  'ASSET_NOT_FOUND',
  'ASSET_PATH_CONFLICT',
  'DRAFT_NOT_EDITABLE',
  'DRAFT_REVISION_CONFLICT',
]);

export const workshopImageFailurePhaseSchema = z.enum([
  'compute_deadline',
  'source_decode',
  'source_provider_info',
  'main_transform',
  'main_output_validation',
  'main_frame_projection',
  'lqip_transform',
  'lqip_output_validation',
  'lqip_frame_projection',
  'normalizer_output_validation',
  'canonical_plan',
  'canonical_object_verification',
  'canonical_write_verification',
]);

export const workshopImageProviderFailureReasonSchema = z.enum([
  'provider_invalid_input',
  'provider_input_area_limit',
  'provider_usage_limit',
  'provider_binding_unavailable',
  'provider_internal_error',
  'provider_rejected',
  'provider_exception',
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
export type WorkshopSourceImageMetadata = z.infer<
  typeof workshopSourceImageMetadataSchema
>;
export type WorkshopImageUploadStatus = z.infer<typeof workshopImageUploadStatusSchema>;
export type BeginImageUploadCommandV1 = z.infer<typeof beginImageUploadCommandSchemaV1>;
export type BeginImageUploadCommand = z.infer<typeof beginImageUploadCommandCodec.currentSchema>;
export type NormalizeImageUploadCommandV1 = z.infer<
  typeof normalizeImageUploadCommandSchemaV1
>;
export type CancelImageUploadCommandV1 = z.infer<typeof cancelImageUploadCommandSchemaV1>;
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
export type CancelledImageUploadV1 = z.infer<typeof cancelledImageUploadSchemaV1>;
export type NormalizedImageUploadV1 = z.infer<typeof normalizedImageUploadSchemaV1>;
export type AttachedNormalizedImageV1 = z.infer<typeof attachedNormalizedImageSchemaV1>;
export type PrivateImagePreviewMetadataV1 = z.infer<
  typeof privateImagePreviewMetadataSchemaV1
>;
export type NormalizedPrivateImageMetadataV1 = z.infer<
  typeof normalizedPrivateImageMetadataSchemaV1
>;
export type WorkshopImageErrorCode = z.infer<typeof workshopImageErrorCodeSchema>;
export type WorkshopImageFailurePhase = z.infer<
  typeof workshopImageFailurePhaseSchema
>;
export type WorkshopImageProviderFailureReason = z.infer<
  typeof workshopImageProviderFailureReasonSchema
>;

export type WorkshopImageErrorOptions = ErrorOptions & Readonly<{
  phase?: WorkshopImageFailurePhase;
  reason?: WorkshopImageProviderFailureReason;
}>;

export function sameNormalizedPrivateImageMetadata(
  expected: NormalizedPrivateImageMetadataV1,
  actual: NormalizedPrivateImageMetadataV1,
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
  readonly phase: WorkshopImageFailurePhase | undefined;
  readonly reason: WorkshopImageProviderFailureReason | undefined;

  constructor(
    readonly code: WorkshopImageErrorCode,
    message: string,
    options?: WorkshopImageErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopImageError';
    this.phase = options?.phase;
    this.reason = options?.reason;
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
