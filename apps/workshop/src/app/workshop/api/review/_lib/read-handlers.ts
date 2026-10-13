import 'server-only';

import { draftStylePathSchemaV1, entryIdSchema } from '@/modules/content/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { hasWorkshopSession } from '@/modules/identity/server/request-actor';
import {
  workshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-request-identity';
import {
  authorSubmissionRejectionTransportResponseSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  reviewDiffDataTransportResponseSchemaV1,
  reviewQueueTransportResponseSchemaV1,
  reviewSubmissionDetailTransportResponseSchemaV2,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionSectionTransportCodec,
  reviewSubmissionEntryRawTransportResponseSchemaV1,
  reviewSubmissionSectionQuerySchemaV2,
  reviewSubmissionSectionTransportResponseSchemaV2,
  type ReviewSubmissionSectionQueryV2,
} from '@/modules/review/domain';
import {
  workshopReviewReadOperations,
} from '@/modules/review/server/read-operations';
import {
  projectAuthorSubmissionRejectionTransport,
} from '@/modules/review/server/transport';
import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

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

function parseSubmissionSectionQuery(
  request: Request,
): ReviewSubmissionSectionQueryV2 | null {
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
    'opening-presets': new Set(['section', 'offset']),
    'opening-preset': new Set(['section', 'entryId']),
    entry: new Set(['section', 'entryId']),
    readme: new Set(['section']),
    styles: new Set(['section', 'offset']),
    style: new Set(['section', 'path']),
    assets: new Set(['section', 'offset']),
    validation: new Set(['section', 'offset']),
    feedback: new Set(['section', 'offset']),
  };
  const allowedForKind = allowedByKind[kind];
  if (!allowedForKind || [...values.keys()].some((key) => !allowedForKind.has(key))) {
    return null;
  }
  const offset = values.get('offset');
  if (offset !== undefined && !/^(?:0|[1-9]\d*)$/u.test(offset)) return null;
  const parsed = reviewSubmissionSectionQuerySchemaV2.safeParse({
    kind,
    ...(offset === undefined ? {} : { offset: Number(offset) }),
    ...(values.has('entryId') ? { entryId: values.get('entryId') } : {}),
    ...(values.has('path') ? { path: values.get('path') } : {}),
  });
  return parsed.success ? parsed.data : null;
}

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop review',
  );
}

function reviewPermissionRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'Workshop review permission is required',
  );
}

async function readAsActor<Result>(
  request: Request,
  operation: Parameters<
    typeof workshopReadOnlyRequestIdentity.withReadOnlyActor<Result>
  >[1],
  environment: WorkshopEnvironment,
): Promise<Result> {
  const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
    request,
    operation,
    environment,
  );
  if (!outcome) {
    if (await hasWorkshopSession(request, environment)) {
      throw reviewPermissionRequired();
    }
    throw authenticationRequired();
  }
  return outcome.result;
}

const environment: WorkshopEnvironment = process.env;

  function disabled(): Response | null {
    return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : workshopReviewHttpError('NOT_FOUND');
  }

  async function listQueue(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const query = parseWorkshopReviewQueueQuery(request);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');
    try {
      const queue = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.listQueue(
          actor,
          transaction,
          query,
        ),
        environment,
      );
      return workshopBrowserJsonResponse(reviewQueueTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: queue,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'list_queue',
        projectWorkshopReviewHttpError,
        request,
      );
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
    const search = new URL(request.url).searchParams;
    const includeInitialSections = search.get('include') === 'initial-sections';
    if (search.size > 0 && (search.size !== 1 || !includeInitialSections)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    try {
      const detail = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getSubmission(
          actor,
          transaction,
          parameters.submissionId,
          { includeInitialSections },
        ),
        environment,
      );
      return workshopBrowserJsonResponse(reviewSubmissionDetailTransportResponseSchemaV2, reviewSubmissionDetailTransportCodec.encode(detail), { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_submission',
        projectWorkshopReviewHttpError,
        request,
      );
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
      const section = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getSubmissionSection(
          actor,
          transaction,
          parameters.submissionId,
          query,
        ),
        environment,
      );
      return workshopBrowserJsonResponse(
        reviewSubmissionSectionTransportResponseSchemaV2,
        reviewSubmissionSectionTransportCodec.encode(section),
        { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_submission_section',
        projectWorkshopReviewHttpError,
        request,
      );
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
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    try {
      const source = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getSubmissionReadme(
          actor,
          transaction,
          parameters.submissionId,
        ),
        environment,
      );
      if (source === null) return workshopReviewHttpError('NOT_FOUND');
      return new Response(request.method === 'HEAD' ? null : source, {
        headers: {
          ...REVIEW_README_HEADERS,
          'Content-Length': String(Buffer.byteLength(source, 'utf8')),
        },
      });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_submission_readme',
        projectWorkshopReviewHttpError,
        request,
      );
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
      return workshopReviewHeadResponse(request, workshopReviewHttpError('NOT_FOUND'));
    }
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHeadResponse(request, workshopReviewHttpError('INVALID_REQUEST'));
    }
    try {
      const entry = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getSubmissionEntry(
          actor,
          transaction,
          parameters.submissionId,
          parameters.entryId,
        ),
        environment,
      );
      return workshopReviewHeadResponse(
        request,
        workshopReviewRawJsonResponse(
          reviewSubmissionEntryRawTransportResponseSchemaV1,
          { schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION, data: entry },
          {
            headers: {
              ...REVIEW_SOURCE_HEADERS,
              'Content-Disposition': `inline; filename="${parameters.entryId}.json"`,
            },
          },
        ),
      );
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
      const source = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getSubmissionStyle(
          actor,
          transaction,
          parameters.submissionId,
          parameters.path,
        ),
        environment,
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
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_submission_style',
        projectWorkshopReviewHttpError,
        request,
      );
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
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    try {
      const diff = await readAsActor(
        request,
        (actor, transaction) => workshopReviewReadOperations.getDiff(
          actor,
          transaction,
          parameters.submissionId,
        ),
        environment,
      );
      return workshopBrowserJsonResponse(reviewDiffDataTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: diff,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_submission_diff',
        projectWorkshopReviewHttpError,
        request,
      );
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
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    try {
      const rejection = await readAsActor(
        request,
        async (actor, transaction) => projectAuthorSubmissionRejectionTransport(
          await workshopReviewReadOperations.getRejection(
            actor,
            transaction,
            parameters.submissionId,
          ),
        ),
        environment,
      );
      return workshopBrowserJsonResponse(authorSubmissionRejectionTransportResponseSchemaV1, {
        schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
        data: rejection,
      }, { headers: WORKSHOP_REVIEW_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'review',
        'get_rejection',
        projectWorkshopReviewHttpError,
        request,
      );
    }
  }

export const workshopReviewReadHttpHandlers = Object.freeze({
  listQueue,
  getSubmission,
  getSubmissionSection,
  getSubmissionReadme,
  getSubmissionEntry,
  getSubmissionStyle,
  getDiff,
  getRejection,
});
