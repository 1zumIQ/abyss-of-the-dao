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
  localPreviewInteractionNodeSchemaV1,
} from '@/modules/local-preview/ui/view-model';

export const WorkshopLocalPreviewDetailMessageSchemaVersion = 1 as const;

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

export const workshopLocalPreviewDetailRequestDataSchemaV1 =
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

export const workshopLocalPreviewDetailErrorCodeSchemaV1 = z.enum([
  'PREVIEW_NOT_READY',
  'PACKAGE_NOT_FOUND',
  'ENTRY_NOT_FOUND',
  'CONTENT_UNVERIFIED',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

export const workshopLocalPreviewDetailResponseDataSchemaV1 =
  z.discriminatedUnion('status', [
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('success'),
      result: z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('node'),
          node: localPreviewInteractionNodeSchemaV1,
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
      code: workshopLocalPreviewDetailErrorCodeSchemaV1,
    }),
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('stale'),
    }),
  ]);

const requestEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopLocalPreviewDetailMessageSchemaVersion,
  workshopLocalPreviewDetailRequestDataSchemaV1,
);
const responseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopLocalPreviewDetailMessageSchemaVersion,
  workshopLocalPreviewDetailResponseDataSchemaV1,
);

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailRequestDataSchemaV1,
  persistedSchema: requestEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});
const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailResponseDataSchemaV1,
  persistedSchema: responseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type WorkshopLocalPreviewDetailRequestV1 = z.infer<
  typeof workshopLocalPreviewDetailRequestDataSchemaV1
>;
export type WorkshopLocalPreviewDetailResponseV1 = z.infer<
  typeof workshopLocalPreviewDetailResponseDataSchemaV1
>;
export type WorkshopLocalPreviewDetailErrorCodeV1 = z.infer<
  typeof workshopLocalPreviewDetailErrorCodeSchemaV1
>;

export function encodeWorkshopLocalPreviewDetailRequest(
  input: WorkshopLocalPreviewDetailRequestV1,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailRequest(
  input: unknown,
): WorkshopLocalPreviewDetailRequestV1 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopLocalPreviewDetailResponse(
  input: WorkshopLocalPreviewDetailResponseV1,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailResponse(
  input: unknown,
): WorkshopLocalPreviewDetailResponseV1 {
  return responseCodec.decode(input).data;
}
