import { z } from 'zod';
import { actionIdSchema as requestIdSchema } from '@daoyuan/previewer/domain/proposal';

import {
  localPreviewPackageContentEntrySelectionSchemaV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  localPreviewInteractionEntryContentDetailSchemaV1,
  localPreviewReplacementBodySchema,
  localPreviewRestoreChangesSchema,
  nodeKindSchema,
  localPreviewInteractionNodeSchemaV1,
} from '@daoyuan/previewer/view-model';

import { workshopWorkerExceptionSchema } from './worker-exception';

// Selected details travel on the main Preview channel's dedicated Worker, which
// comes from the page's own build, so messages carry no Envelope.

const sessionRevisionSchema = z.number().int().nonnegative().safe();

const detailRequestMetadataShape = {
  channel: z.literal('local-preview-detail'),
  requestId: requestIdSchema,
  sessionRevision: sessionRevisionSchema,
} as const;

const workshopLocalPreviewDetailRequestSchema =
  z.discriminatedUnion('kind', [
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('node'),
      nodeKind: nodeKindSchema,
      ownerId: z.string().min(1).max(512),
    }),
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('replacement-body'),
      target: localPreviewReplacementBodySchema.shape.target,
    }),
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('restore-changes'),
      target: localPreviewRestoreChangesSchema.shape.target,
    }),
    z.object({
      ...detailRequestMetadataShape,
      kind: z.literal('package-entry-content'),
      ...localPreviewPackageContentEntrySelectionSchemaV1.shape,
    }),
  ]);

const workshopLocalPreviewDetailErrorCodeSchema = z.enum([
  'PREVIEW_NOT_READY',
  'PACKAGE_NOT_FOUND',
  'ENTRY_NOT_FOUND',
  'CONTENT_UNVERIFIED',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

const workshopLocalPreviewDetailResponseSchema =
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
          kind: z.literal('replacement-body'),
          detail: localPreviewReplacementBodySchema,
        }),
        z.object({
          kind: z.literal('restore-changes'),
          detail: localPreviewRestoreChangesSchema,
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
      code: workshopLocalPreviewDetailErrorCodeSchema,
      /**
       * The ID of the Worker's own Console record of an unexpected failure,
       * which the page reuses for its report so both records correlate.
       */
      failureId: z.uuid().optional(),
      exception: workshopWorkerExceptionSchema.optional(),
    }),
    z.object({
      channel: z.literal('local-preview-detail'),
      requestId: requestIdSchema,
      sessionRevision: sessionRevisionSchema,
      status: z.literal('stale'),
    }),
  ]);

export type WorkshopLocalPreviewDetailRequest = z.infer<
  typeof workshopLocalPreviewDetailRequestSchema
>;
export type WorkshopLocalPreviewDetailResponse = z.infer<
  typeof workshopLocalPreviewDetailResponseSchema
>;
export type WorkshopLocalPreviewDetailErrorCode = z.infer<
  typeof workshopLocalPreviewDetailErrorCodeSchema
>;

/**
 * Whether a message claims the selected-detail lineage. Its decoder still
 * validates the whole message; this only routes it without a failed parse.
 */
export function isWorkshopLocalPreviewDetailMessage(input: unknown): boolean {
  return typeof input === 'object'
    && input !== null
    && (input as Readonly<{ channel?: unknown }>).channel
      === 'local-preview-detail';
}

export function encodeWorkshopLocalPreviewDetailRequest(
  input: WorkshopLocalPreviewDetailRequest,
): WorkshopLocalPreviewDetailRequest {
  return workshopLocalPreviewDetailRequestSchema.parse(input);
}

export function decodeWorkshopLocalPreviewDetailRequest(
  input: unknown,
): WorkshopLocalPreviewDetailRequest {
  return workshopLocalPreviewDetailRequestSchema.parse(input);
}

export function encodeWorkshopLocalPreviewDetailResponse(
  input: WorkshopLocalPreviewDetailResponse,
): WorkshopLocalPreviewDetailResponse {
  return workshopLocalPreviewDetailResponseSchema.parse(input);
}

export function decodeWorkshopLocalPreviewDetailResponse(
  input: unknown,
): WorkshopLocalPreviewDetailResponse {
  return workshopLocalPreviewDetailResponseSchema.parse(input);
}
