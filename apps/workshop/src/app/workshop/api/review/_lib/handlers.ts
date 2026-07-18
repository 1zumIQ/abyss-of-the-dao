import 'server-only';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@/modules/assets/domain';
import {
  WorkshopReviewProtocolSchemaVersion,
  acquireReviewClaimCommandSchemaV1,
  approveSubmissionCommandSchemaV1,
  createRejectedRevisionCommandSchemaV1,
  getReviewAssetPreviewCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  rejectedRevisionResponseSchemaV1,
  rejectSubmissionCommandSchemaV1,
  releaseReviewClaimCommandSchemaV1,
  reviewClaimResponseSchemaV1,
  reviewDecisionResponseSchemaV1,
  reviewDiffResponseSchemaV1,
  reviewQueueResponseSchemaV1,
  reviewSubmissionDetailResponseSchemaV1,
  submissionRejectionResponseSchemaV1,
  type AcquireReviewClaimCommandV1,
  type CreateRejectedRevisionCommandV1,
  type GetReviewAssetPreviewCommandV1,
  type GetReviewSubmissionCommandV1,
  type ListReviewQueueQueryV1,
  type ReleaseReviewClaimCommandV1,
  type ReviewDiffDataV1,
  type ReviewQueueReadModelV1,
  type ReviewSubmissionDetailReadModelV1,
  type SubmissionRejectionReadModelV1,
} from '@/modules/review/domain';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';

import {
  WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
  WORKSHOP_REVIEW_NO_STORE_HEADERS,
  mapWorkshopReviewHttpError,
  workshopReviewHttpError,
} from './http';
import { parseWorkshopReviewQueueQuery } from './query';

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const submissionAssetParametersSchema =
  getReviewAssetPreviewCommandSchemaV1.shape.data;
const reviewDecisionCommandSchemaV1 = z.union([
  approveSubmissionCommandSchemaV1,
  rejectSubmissionCommandSchemaV1,
]);
const reviewClaimMutationResultSchema = z.strictObject({
  value: reviewClaimResponseSchemaV1.shape.data,
  changed: z.boolean(),
});
const reviewDecisionMutationResultSchema = z.strictObject({
  value: reviewDecisionResponseSchemaV1.shape.data,
  changed: z.boolean(),
});
const rejectedRevisionMutationResultSchema = z.strictObject({
  value: rejectedRevisionResponseSchemaV1.shape.data,
  changed: z.boolean(),
});

const previewResultSchema = z.strictObject({
  bytes: z.instanceof(Uint8Array),
  metadata: z.strictObject({
    size: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).safe(),
    etag: z.string().min(1).max(1_024).regex(/^[!#-~]+$/u),
    contentType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
  }),
}).superRefine(({ bytes, metadata }, context) => {
  if (bytes.byteLength !== metadata.size) {
    context.addIssue({
      code: 'custom',
      path: ['metadata', 'size'],
      message: 'Review preview metadata must match the verified response bytes',
    });
  }
});

const REVIEW_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type ReviewDecisionCommandV1 = z.infer<typeof reviewDecisionCommandSchemaV1>;

export type WorkshopReviewRouteService = Readonly<{
  listQueue: (
    request: Request,
    query: ListReviewQueueQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewQueueReadModelV1>;
  getSubmission: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionDetailReadModelV1>;
  acquireClaim: (
    request: Request,
    command: AcquireReviewClaimCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof reviewClaimMutationResultSchema>>;
  releaseClaim: (
    request: Request,
    command: ReleaseReviewClaimCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof reviewClaimMutationResultSchema>>;
  decide: (
    request: Request,
    command: ReviewDecisionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof reviewDecisionMutationResultSchema>>;
  getDiff: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewDiffDataV1>;
  getRejection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<SubmissionRejectionReadModelV1>;
  createRejectedRevision: (
    request: Request,
    command: CreateRejectedRevisionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof rejectedRevisionMutationResultSchema>>;
  getAssetPreview: (
    request: Request,
    command: GetReviewAssetPreviewCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof previewResultSchema>>;
}>;

export type WorkshopReviewHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopReviewRouteService;
  environment: WorkshopEnvironment;
}>;

function isWorkshopEnabled(environment: WorkshopEnvironment): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

async function readParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function submissionCommand(submissionId: string): GetReviewSubmissionCommandV1 {
  return getReviewSubmissionCommandSchemaV1.parse({
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: { submissionId },
  });
}

export function createWorkshopReviewHttpHandlers(
  dependencies: WorkshopReviewHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopReviewHttpError('NOT_FOUND');
  }

  async function listQueue(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const query = parseWorkshopReviewQueueQuery(request);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');

    try {
      const queue = await dependencies.getRequestService().listQueue(
        request,
        query,
        dependencies.environment,
      );
      return Response.json(reviewQueueResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: queue,
      }), { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function getSubmission(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const detail = await dependencies.getRequestService().getSubmission(
        request,
        submissionCommand(parameters.submissionId),
        dependencies.environment,
      );
      return Response.json(reviewSubmissionDetailResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: detail,
      }), { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function acquireClaim(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, acquireReviewClaimCommandSchemaV1);
    if (!body.ok) return workshopReviewHttpError(body.code, body.status);
    if (body.value.data.submissionId !== parameters.submissionId) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const result = reviewClaimMutationResultSchema.parse(
        await dependencies.getRequestService().acquireClaim(
          request,
          body.value,
          dependencies.environment,
        ),
      );
      const response = reviewClaimResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      });
      return Response.json(response, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function releaseClaim(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, releaseReviewClaimCommandSchemaV1);
    if (!body.ok) return workshopReviewHttpError(body.code, body.status);
    if (body.value.data.submissionId !== parameters.submissionId) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const result = reviewClaimMutationResultSchema.parse(
        await dependencies.getRequestService().releaseClaim(
          request,
          body.value,
          dependencies.environment,
        ),
      );
      return Response.json(reviewClaimResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }), {
        status: 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function decide(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(request, reviewDecisionCommandSchemaV1);
    if (!body.ok) return workshopReviewHttpError(body.code, body.status);
    if (body.value.data.submissionId !== parameters.submissionId) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const result = reviewDecisionMutationResultSchema.parse(
        await dependencies.getRequestService().decide(
          request,
          body.value,
          dependencies.environment,
        ),
      );
      return Response.json(reviewDecisionResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }), {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function getDiff(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const diff = await dependencies.getRequestService().getDiff(
        request,
        submissionCommand(parameters.submissionId),
        dependencies.environment,
      );
      return Response.json(reviewDiffResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: diff,
      }), { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function getRejection(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const rejection = await dependencies.getRequestService().getRejection(
        request,
        submissionCommand(parameters.submissionId),
        dependencies.environment,
      );
      return Response.json(submissionRejectionResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: rejection,
      }), { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function createRejectedRevision(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      createRejectedRevisionCommandSchemaV1,
    );
    if (!body.ok) return workshopReviewHttpError(body.code, body.status);
    if (body.value.data.submissionId !== parameters.submissionId) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    try {
      const result = rejectedRevisionMutationResultSchema.parse(
        await dependencies.getRequestService().createRejectedRevision(
          request,
          body.value,
          dependencies.environment,
        ),
      );
      return Response.json(rejectedRevisionResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }), {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  async function getAssetPreview(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionAssetParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }

    const command = getReviewAssetPreviewCommandSchemaV1.parse({
      schemaVersion: WorkshopReviewProtocolSchemaVersion,
      data: parameters,
    });
    try {
      const preview = previewResultSchema.parse(
        await dependencies.getRequestService().getAssetPreview(
          request,
          command,
          dependencies.environment,
        ),
      );
      return new Response(preview.bytes, {
        headers: {
          ...REVIEW_PREVIEW_HEADERS,
          'Content-Type': preview.metadata.contentType,
          'Content-Length': String(preview.metadata.size),
          ETag: `"${preview.metadata.etag}"`,
        },
      });
    } catch (error) {
      return mapWorkshopReviewHttpError(error);
    }
  }

  return Object.freeze({
    listQueue,
    getSubmission,
    acquireClaim,
    releaseClaim,
    decide,
    getDiff,
    getRejection,
    createRejectedRevision,
    getAssetPreview,
  });
}
