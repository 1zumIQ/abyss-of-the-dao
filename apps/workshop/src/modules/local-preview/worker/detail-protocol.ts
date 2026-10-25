import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  localPreviewPackageContentEntrySelectionSchemaV1,
} from '@/modules/local-preview/domain/package-release-content';
import {
  localPreviewInteractionEntryContentDetailSchemaV1,
  localPreviewInteractionNodeSchemaV1,
} from '@/modules/local-preview/view-model';

import { workshopWorkerExceptionSchemaV1 } from './worker-exception';

/** v3 adds the Worker's failure ID and carries the exception as bounded text. */
export const WorkshopLocalPreviewDetailMessageSchemaVersion = 3 as const;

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

const workshopLocalPreviewDetailRequestDataSchema =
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

const workshopLocalPreviewDetailErrorCodeSchemaV1 = z.enum([
  'PREVIEW_NOT_READY',
  'PACKAGE_NOT_FOUND',
  'ENTRY_NOT_FOUND',
  'CONTENT_UNVERIFIED',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

const workshopLocalPreviewDetailResponseDataSchema =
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
      /**
       * `CLIENT_PROFILE_LIMIT_EXCEEDED` means this detail could not be built
       * because it exceeded the client profile. The number itself stays in the
       * action diagnostic; this channel reports the code only, so the reader
       * treats it exactly like every other unbuildable detail.
       */
      code: workshopLocalPreviewDetailErrorCodeSchemaV1,
      /**
       * The ID of the Worker's own Console record of an unexpected failure,
       * which the page reuses for its report so both records correlate.
       */
      failureId: z.uuid().optional(),
      exception: workshopWorkerExceptionSchemaV1.optional(),
    }),
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('stale'),
    }),
  ]);

const requestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailRequestDataSchema,
});
const responseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopLocalPreviewDetailMessageSchemaVersion,
  dataSchema: workshopLocalPreviewDetailResponseDataSchema,
});

export type WorkshopLocalPreviewDetailRequest = z.infer<
  typeof workshopLocalPreviewDetailRequestDataSchema
>;
export type WorkshopLocalPreviewDetailResponse = z.infer<
  typeof workshopLocalPreviewDetailResponseDataSchema
>;
export type WorkshopLocalPreviewDetailErrorCodeV1 = z.infer<
  typeof workshopLocalPreviewDetailErrorCodeSchemaV1
>;

export function encodeWorkshopLocalPreviewDetailRequest(
  input: WorkshopLocalPreviewDetailRequest,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailRequest(
  input: unknown,
): WorkshopLocalPreviewDetailRequest {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopLocalPreviewDetailResponse(
  input: WorkshopLocalPreviewDetailResponse,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopLocalPreviewDetailResponse(
  input: unknown,
): WorkshopLocalPreviewDetailResponse {
  return responseCodec.decode(input).data;
}
