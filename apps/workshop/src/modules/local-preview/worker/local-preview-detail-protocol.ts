import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  localPreviewPackageContentEntrySelectionSchemaV1,
} from '@/modules/local-preview/domain/package-release-content';
import {
  localPreviewInteractionEntryContentDetailSchemaV1,
  localPreviewInteractionNodeSchemaV2,
} from '@/modules/local-preview/ui/view-model';

export const WorkshopLocalPreviewDetailMessageSchemaVersion = 2 as const;

const requestIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const sessionRevisionSchema = z.number().int().nonnegative().safe();

const detailRequestMetadataShape = {
  channel: z.literal('local-preview-detail'),
  requestId: requestIdSchema,
  sessionRevision: sessionRevisionSchema,
} as const;

export const workshopLocalPreviewDetailRequestDataSchemaV2 =
  z.discriminatedUnion('kind', [
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('node'),
      nodeKind: z.enum(['component', 'package']),
      ownerId: z.string().min(1).max(512),
    }),
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('package-entry-content'),
      ...localPreviewPackageContentEntrySelectionSchemaV1.shape,
    }),
  ]);

export const workshopLocalPreviewDetailErrorCodeSchemaV2 = z.enum([
  'PREVIEW_NOT_READY',
  'PACKAGE_NOT_FOUND',
  'ENTRY_NOT_FOUND',
  'CONTENT_UNVERIFIED',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

export const workshopLocalPreviewDetailResponseDataSchemaV2 =
  z.discriminatedUnion('status', [
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('success'),
      result: z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('node'),
          node: localPreviewInteractionNodeSchemaV2,
        }),
        z.object({
          kind: z.literal('package-entry-content'),
          detail: localPreviewInteractionEntryContentDetailSchemaV1,
        }),
      ]),
    }),
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('error'),
      code: workshopLocalPreviewDetailErrorCodeSchemaV2,
    }),
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('stale'),
    }),
  ]);

const requestEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopLocalPreviewDetailMessageSchemaVersion,
  workshopLocalPreviewDetailRequestDataSchemaV2,
);
const responseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopLocalPreviewDetailMessageSchemaVersion,
  workshopLocalPreviewDetailResponseDataSchemaV2,
);

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailRequestDataSchemaV2,
  persistedSchema: requestEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});
const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailResponseDataSchemaV2,
  persistedSchema: responseEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

export type WorkshopLocalPreviewDetailRequestV2 = z.infer<
  typeof workshopLocalPreviewDetailRequestDataSchemaV2
>;
export type WorkshopLocalPreviewDetailResponseV2 = z.infer<
  typeof workshopLocalPreviewDetailResponseDataSchemaV2
>;
export type WorkshopLocalPreviewDetailErrorCodeV2 = z.infer<
  typeof workshopLocalPreviewDetailErrorCodeSchemaV2
>;

export function encodeWorkshopLocalPreviewDetailRequest(
  input: WorkshopLocalPreviewDetailRequestV2,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailRequest(
  input: unknown,
): WorkshopLocalPreviewDetailRequestV2 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopLocalPreviewDetailResponse(
  input: WorkshopLocalPreviewDetailResponseV2,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailResponse(
  input: unknown,
): WorkshopLocalPreviewDetailResponseV2 {
  return responseCodec.decode(input).data;
}
