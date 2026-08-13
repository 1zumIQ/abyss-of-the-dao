import 'server-only';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
} from '@/modules/assets/domain';
import { draftStylePathSchemaV1, entryIdSchema } from '@/modules/content/domain';
import {
  WorkshopReviewProtocolSchemaVersion,
  acquireReviewClaimTransportCommandSchemaV1,
  approveSubmissionTransportCommandSchemaV1,
  authorRejectedRevisionTransportResponseSchemaV1,
  authorSubmissionRejectionTransportResponseSchemaV1,
  createAuthorRejectedRevisionCommandSchemaV1,
  getReviewAssetPreviewCommandSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  rejectSubmissionTransportCommandSchemaV1,
  releaseReviewClaimCommandSchemaV1,
  reviewClaimTransportResponseSchemaV1,
  reviewDecisionTransportResponseSchemaV1,
  reviewDiffDataTransportResponseSchemaV1,
  reviewQueueTransportResponseSchemaV1,
  reviewSubmissionDetailTransportResponseSchemaV1,
  reviewSubmissionEntryRawTransportResponseSchemaV1,
  reviewSubmissionSectionQuerySchemaV1,
  reviewSubmissionSectionTransportResponseSchemaV1,
  type AcquireReviewClaimTransportCommandV1,
  type AuthorSubmissionRejectionTransportV1,
  type CreateAuthorRejectedRevisionCommandV1,
  type GetReviewAssetPreviewCommandV1,
  type GetReviewSubmissionCommandV1,
  type ListReviewQueueQueryV1,
  type ReleaseReviewClaimCommandV1,
  type ReviewDiffDataTransportV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionEntryRawTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
  WORKSHOP_REVIEW_NO_STORE_HEADERS,
  projectWorkshopReviewHttpError,
  workshopReviewHeadResponse,
  workshopReviewHttpError,
  workshopReviewRawJsonResponse,
} from './http';
import { parseWorkshopReviewQueueQuery } from './query';

const submissionParametersSchema = getReviewSubmissionCommandSchemaV1.shape.data;
const submissionAssetParametersSchema =
  getReviewAssetPreviewCommandSchemaV1.shape.data;
const submissionEntryParametersSchema = z.object({
  submissionId: submissionParametersSchema.shape.submissionId,
  entryId: entryIdSchema,
});
const submissionStyleParametersSchema = z.object({
  submissionId: submissionParametersSchema.shape.submissionId,
  stylePath: z.array(z.string()).length(2),
}).transform(({ submissionId, stylePath }) => ({
  submissionId,
  path: draftStylePathSchemaV1.parse(stylePath.join('/')),
}));
const reviewDecisionCommandSchemaV1 = z.union([
  rejectSubmissionTransportCommandSchemaV1,
  approveSubmissionTransportCommandSchemaV1,
]);
const reviewClaimMutationResultSchema = z.strictObject({
  value: reviewClaimTransportResponseSchemaV1.shape.data,
  changed: z.boolean(),
});
const reviewDecisionMutationResultSchema = z.strictObject({
  value: reviewDecisionTransportResponseSchemaV1.shape.data,
  changed: z.boolean(),
});
const rejectedRevisionMutationResultSchema = z.strictObject({
  value: authorRejectedRevisionTransportResponseSchemaV1.shape.data,
  changed: z.boolean(),
});

const readableByteStreamSchema = z.custom<ReadableStream<Uint8Array>>(
  (value) => value instanceof ReadableStream,
  'Review asset body must be a readable stream',
);
const previewStreamSchema = z.strictObject({
  stream: readableByteStreamSchema,
}).passthrough();
const previewResultSchema = z.strictObject({
  stream: readableByteStreamSchema,
  metadata: z.strictObject({
    size: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).safe(),
    contentType: z.literal(WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE),
  }),
});

const REVIEW_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);
const REVIEW_README_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Type': 'text/markdown; charset=utf-8',
  'Content-Disposition': `inline; filename="README.md"; filename*=UTF-8''README.md`,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);
const REVIEW_SOURCE_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameters = Readonly<Record<string, string | string[]>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type ReviewDecisionCommandV1 = z.infer<typeof reviewDecisionCommandSchemaV1>;

export type WorkshopReviewRouteService = Readonly<{
  listQueue: (
    request: Request,
    query: ListReviewQueueQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewQueueTransportV1>;
  getSubmission: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionDetailTransportV1>;
  getSubmissionSection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    query: ReviewSubmissionSectionQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionSectionTransportV1>;
  getSubmissionReadme: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<string | null>;
  getSubmissionEntry: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    entryId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionEntryRawTransportV1>;
  getSubmissionStyle: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    path: string,
    environment?: WorkshopEnvironment,
  ) => Promise<string>;
  acquireClaim: (
    request: Request,
    command: AcquireReviewClaimTransportCommandV1,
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
  ) => Promise<ReviewDiffDataTransportV1>;
  getRejection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<AuthorSubmissionRejectionTransportV1>;
  createRejectedRevision: (
    request: Request,
    command: CreateAuthorRejectedRevisionCommandV1,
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

function parseSubmissionSectionQuery(
  request: Request,
): ReviewSubmissionSectionQueryV1 | null {
  const search = new URL(request.url).searchParams;
  const values = new Map<string, string>();
  for (const [key, value] of search) {
    if (values.has(key)) return null;
    values.set(key, value);
  }
  const allowed = new Set(['section', 'offset', 'entryId', 'path']);
  if ([...values.keys()].some((key) => !allowed.has(key))) return null;
  const kind = values.get('section');
  if (!kind) return null;
  const allowedByKind: Readonly<Record<string, ReadonlySet<string>>> = {
    package: new Set(['section']),
    relations: new Set(['section', 'offset']),
    entries: new Set(['section', 'offset']),
    entry: new Set(['section', 'entryId']),
    readme: new Set(['section']),
    styles: new Set(['section', 'offset']),
    style: new Set(['section', 'path']),
    assets: new Set(['section', 'offset']),
    validation: new Set(['section', 'offset']),
    feedback: new Set(['section', 'offset']),
  };
  const allowedForKind = allowedByKind[kind];
  if (
    !allowedForKind
    || [...values.keys()].some((key) => !allowedForKind.has(key))
  ) {
    return null;
  }
  const offset = values.get('offset');
  if (offset !== undefined && !/^(?:0|[1-9]\d*)$/u.test(offset)) return null;
  const parsed = reviewSubmissionSectionQuerySchemaV1.safeParse({
    kind,
    ...(offset === undefined ? {} : { offset: Number(offset) }),
    ...(values.has('entryId') ? { entryId: values.get('entryId') } : {}),
    ...(values.has('path') ? { path: values.get('path') } : {}),
  });
  return parsed.success ? parsed.data : null;
}

export function createWorkshopReviewHttpHandlers(
  dependencies: WorkshopReviewHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopReviewHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request): Response | null {
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return workshopReviewHttpError(
      result.reason === 'CONFIGURATION_INVALID'
        ? 'SERVICE_UNAVAILABLE'
        : 'FORBIDDEN',
    );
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
      return workshopBrowserJsonResponse(reviewQueueTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: queue,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'list_queue', projectWorkshopReviewHttpError, request);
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
      return workshopBrowserJsonResponse(reviewSubmissionDetailTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: detail,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_submission', projectWorkshopReviewHttpError, request);
    }
  }

  async function getSubmissionSection(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    const query = parseSubmissionSectionQuery(request);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');

    try {
      const section = await dependencies.getRequestService().getSubmissionSection(
        request,
        submissionCommand(parameters.submissionId),
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(
        reviewSubmissionSectionTransportResponseSchemaV1,
        {
          schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
          data: section,
        },
        { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_submission_section', projectWorkshopReviewHttpError, request);
    }
  }

  async function getSubmissionReadme(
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
      const source = await dependencies.getRequestService().getSubmissionReadme(
        request,
        submissionCommand(parameters.submissionId),
        dependencies.environment,
      );
      if (source === null) return workshopReviewHttpError('NOT_FOUND');
      const contentLength = Buffer.byteLength(source, 'utf8');
      return new Response(request.method === 'HEAD' ? null : source, {
        headers: {
          ...REVIEW_README_HEADERS,
          'Content-Length': String(contentLength),
        },
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_submission_readme', projectWorkshopReviewHttpError, request);
    }
  }

  async function getSubmissionEntry(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return workshopReviewHeadResponse(request, unavailable);
    const parameters = await readParameters(params, submissionEntryParametersSchema);
    if (!parameters) {
      return workshopReviewHeadResponse(
        request,
        workshopReviewHttpError('NOT_FOUND'),
      );
    }
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHeadResponse(
        request,
        workshopReviewHttpError('INVALID_REQUEST'),
      );
    }

    try {
      const entry = await dependencies.getRequestService().getSubmissionEntry(
        request,
        submissionCommand(parameters.submissionId),
        parameters.entryId,
        dependencies.environment,
      );
      const response = workshopReviewRawJsonResponse(
        reviewSubmissionEntryRawTransportResponseSchemaV1,
        { schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION, data: entry },
        {
          headers: {
            ...REVIEW_SOURCE_HEADERS,
            'Content-Disposition': `inline; filename="${parameters.entryId}.json"`,
          },
        },
      );
      return workshopReviewHeadResponse(request, response);
    } catch (error) {
      return workshopReviewHeadResponse(
        request,
        mapAndReportWorkshopHttpFailure(
          error,
          'review',
          'get_submission_entry',
          projectWorkshopReviewHttpError,
          request,
        ),
      );
    }
  }

  async function getSubmissionStyle(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(params, submissionStyleParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');

    try {
      const source = await dependencies.getRequestService().getSubmissionStyle(
        request,
        submissionCommand(parameters.submissionId),
        parameters.path,
        dependencies.environment,
      );
      const filename = parameters.path.slice('assets/'.length);
      return new Response(request.method === 'HEAD' ? null : source, {
        headers: {
          ...REVIEW_SOURCE_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `inline; filename="${filename}"`,
          'Content-Length': String(Buffer.byteLength(source, 'utf8')),
        },
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_submission_style', projectWorkshopReviewHttpError, request);
    }
  }

  async function acquireClaim(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      acquireReviewClaimTransportCommandSchemaV1,
    );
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
      const response = reviewClaimTransportResponseSchemaV1.parse({
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      });
      return workshopBrowserJsonResponse(reviewClaimTransportResponseSchemaV1, response, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'acquire_claim', projectWorkshopReviewHttpError, request);
    }
  }

  async function releaseClaim(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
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
      return workshopBrowserJsonResponse(reviewClaimTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }, {
        status: 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'release_claim', projectWorkshopReviewHttpError, request);
    }
  }

  async function decide(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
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
      return workshopBrowserJsonResponse(reviewDecisionTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'decide_submission', projectWorkshopReviewHttpError, request);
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
      return workshopBrowserJsonResponse(reviewDiffDataTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: diff,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_submission_diff', projectWorkshopReviewHttpError, request);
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
      return workshopBrowserJsonResponse(authorSubmissionRejectionTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: rejection,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_rejection', projectWorkshopReviewHttpError, request);
    }
  }

  async function createRejectedRevision(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = await readParameters(params, submissionParametersSchema);
    if (!parameters) return workshopReviewHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      createAuthorRejectedRevisionCommandSchemaV1,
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
      return workshopBrowserJsonResponse(authorRejectedRevisionTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: result.value,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'create_rejected_revision', projectWorkshopReviewHttpError, request);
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
      const rawPreview = await dependencies.getRequestService().getAssetPreview(
        request,
        command,
        dependencies.environment,
      );
      const parsedPreview = previewResultSchema.safeParse(rawPreview);
      if (!parsedPreview.success) {
        const parsedStream = previewStreamSchema.safeParse(rawPreview);
        if (parsedStream.success) {
          await parsedStream.data.stream.cancel().catch(() => undefined);
        }
        throw parsedPreview.error;
      }
      const preview = parsedPreview.data;
      return new Response(preview.stream, {
        headers: {
          ...REVIEW_PREVIEW_HEADERS,
          'Content-Type': preview.metadata.contentType,
          'Content-Length': String(preview.metadata.size),
        },
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(error, 'review', 'get_asset_preview', projectWorkshopReviewHttpError, request);
    }
  }

  return Object.freeze({
    listQueue,
    getSubmission,
    getSubmissionSection,
    getSubmissionReadme,
    getSubmissionEntry,
    getSubmissionStyle,
    acquireClaim,
    releaseClaim,
    decide,
    getDiff,
    getRejection,
    createRejectedRevision,
    getAssetPreview,
  });
}
