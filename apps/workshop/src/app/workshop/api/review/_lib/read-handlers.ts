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
  reviewSubmissionDetailTransportResponseSchemaV3,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionSectionTransportCodec,
  reviewSubmissionEntryRawTransportResponseSchemaV1,
  reviewSubmissionSectionQuerySchemaV2,
  reviewSubmissionSectionTransportResponseSchemaV2,
  WorkshopReviewProtocolSchemaVersion,
  type ReviewSubmissionSectionQueryV2,
} from '@/modules/review/domain';
import {
  workshopReviewReadOperations,
} from '@/modules/review/server/read-operations';
import {
  projectAuthorSubmissionRejectionTransport,
} from '@/modules/review/server/transport';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

import {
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
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Content-Type': 'text/markdown; charset=utf-8',
  'Content-Disposition': `inline; filename="README.md"; filename*=UTF-8''README.md`,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);
const REVIEW_SOURCE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameters = Readonly<Record<string, string | string[]>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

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

const environment: WorkshopEnvironment = process.env;

async function readAsActor<Result>(
  request: Request,
  operation: Parameters<
    typeof workshopReadOnlyRequestIdentity.withReadOnlyActor<Result>
  >[1],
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

/** Applies the zone and route-parameter gates before any query validation. */
async function readRoute<Input>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Input>,
): Promise<Input | Response> {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const parameters = await readWorkshopRouteParameters(params, schema);
  return parameters ?? workshopReviewHttpError('NOT_FOUND');
}

async function respond(
  request: Request,
  operation: string,
  read: () => Promise<Response>,
): Promise<Response> {
  try {
    return await read();
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'review',
      operation,
      projectWorkshopReviewHttpError,
      request,
    );
  }
}

function noStoreJson<Data>(
  schema: z.ZodType<Readonly<{ schemaVersion: number; data: Data }>>,
  data: Data,
): Response {
  return workshopBrowserJsonResponse(schema, {
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data,
  }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
}

async function listQueue(request: Request): Promise<Response> {
  if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopReviewHttpError('NOT_FOUND');
  }
  const query = parseWorkshopReviewQueueQuery(request);
  if (!query) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'list_queue', async () => noStoreJson(
    reviewQueueTransportResponseSchemaV1,
    await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.listQueue(actor, transaction, query)
    )),
  ));
}

async function getSubmission(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  const search = new URL(request.url).searchParams;
  const includeInitialSections = search.get('include') === 'initial-sections';
  if (search.size > 0 && (search.size !== 1 || !includeInitialSections)) {
    return workshopReviewHttpError('INVALID_REQUEST');
  }
  return respond(request, 'get_submission', async () => {
    const detail = await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getSubmission(
        actor,
        transaction,
        parameters.submissionId,
        { includeInitialSections },
      )
    ));
    return workshopBrowserJsonResponse(
      reviewSubmissionDetailTransportResponseSchemaV3,
      reviewSubmissionDetailTransportCodec.encode(detail),
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    );
  });
}

async function getSubmissionSection(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  const query = parseSubmissionSectionQuery(request);
  if (!query) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'get_submission_section', async () => {
    const section = await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getSubmissionSection(
        actor,
        transaction,
        parameters.submissionId,
        query,
      )
    ));
    return workshopBrowserJsonResponse(
      reviewSubmissionSectionTransportResponseSchemaV2,
      reviewSubmissionSectionTransportCodec.encode(section),
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    );
  });
}

async function getSubmissionReadme(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'get_submission_readme', async () => {
    const source = await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getSubmissionReadme(actor, transaction, parameters.submissionId)
    ));
    if (source === null) return workshopReviewHttpError('NOT_FOUND');
    return new Response(request.method === 'HEAD' ? null : source, {
      headers: {
        ...REVIEW_README_HEADERS,
        'Content-Length': String(Buffer.byteLength(source, 'utf8')),
      },
    });
  });
}

async function getSubmissionEntry(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionEntryParametersSchema);
  if (parameters instanceof Response) return workshopReviewHeadResponse(request, parameters);
  if (!hasNoQueryParameters(request)) {
    return workshopReviewHeadResponse(request, workshopReviewHttpError('INVALID_REQUEST'));
  }
  return workshopReviewHeadResponse(request, await respond(request, 'get_submission_entry', async () => {
    const entry = await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getSubmissionEntry(
        actor,
        transaction,
        parameters.submissionId,
        parameters.entryId,
      )
    ));
    return workshopReviewRawJsonResponse(
      reviewSubmissionEntryRawTransportResponseSchemaV1,
      { schemaVersion: WorkshopReviewProtocolSchemaVersion, data: entry },
      {
        headers: {
          ...REVIEW_SOURCE_HEADERS,
          'Content-Disposition': `inline; filename="${parameters.entryId}.json"`,
        },
      },
    );
  }));
}

async function getSubmissionStyle(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionStyleParametersSchema);
  if (parameters instanceof Response) return parameters;
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'get_submission_style', async () => {
    const source = await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getSubmissionStyle(
        actor,
        transaction,
        parameters.submissionId,
        parameters.path,
      )
    ));
    const filename = parameters.path.slice('assets/'.length);
    return new Response(request.method === 'HEAD' ? null : source, {
      headers: {
        ...REVIEW_SOURCE_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Content-Length': String(Buffer.byteLength(source, 'utf8')),
      },
    });
  });
}

async function getDiff(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'get_submission_diff', async () => noStoreJson(
    reviewDiffDataTransportResponseSchemaV1,
    await readAsActor(request, (actor, transaction) => (
      workshopReviewReadOperations.getDiff(actor, transaction, parameters.submissionId)
    )),
  ));
}

async function getRejection(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const parameters = await readRoute(params, submissionParametersSchema);
  if (parameters instanceof Response) return parameters;
  if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
  return respond(request, 'get_rejection', async () => noStoreJson(
    authorSubmissionRejectionTransportResponseSchemaV1,
    await readAsActor(request, async (actor, transaction) => (
      projectAuthorSubmissionRejectionTransport(
        await workshopReviewReadOperations.getRejection(
          actor,
          transaction,
          parameters.submissionId,
        ),
      )
    )),
  ));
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
