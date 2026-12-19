import 'server-only';

import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  authorSubmissionRejectionTransportResponseSchemaV1,
  getReviewSubmissionCommandSchemaV1,
  reviewDiffDataTransportCodec,
  reviewDiffDataTransportResponseSchemaV2,
  reviewQueueTransportResponseSchemaV1,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionSectionTransportCodec,
  parseReviewSubmissionSectionSearch,
  WorkshopReviewError,
  WorkshopReviewProtocolSchemaVersion,
} from '@daoyuan/review/domain';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  workshopReviewReadOperations,
} from '@/platform/review/read-runtime';
import {
  projectAuthorSubmissionRejectionTransport,
} from '@daoyuan/review/server/transport';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
} from '@/app/workshop/api/_lib/http';
import {
  workshopBrowserJsonResponse,
  workshopValidatedBrowserJsonResponse,
} from '@daoyuan/workshop-client/server/browser-json';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  workshopReviewHeadResponse,
  workshopReviewHttpError,
  workshopReviewRawJsonResponse,
} from './http';
import {
  parseWorkshopReviewDecisionsQuery,
  parseWorkshopReviewQueueQuery,
} from './query';
import { readAsActor, readRoute, respond } from './read-route';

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

const environment: WorkshopEnvironment = process.env;

function noStoreJson<Data>(
  schema: z.ZodType<Readonly<{ schemaVersion: number; data: Data }>>,
  data: Data,
): Response {
  return workshopBrowserJsonResponse(schema, {
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data,
  }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
}

/**
 * A desk page answers with its unverifiable rows named by ID only, so the integrity failure that
 * used to fail the page is reported here instead.
 */
function reportUnavailableDeskRows(
  request: Request,
  operation: 'list_queue' | 'list_decisions',
  page: Readonly<{ unavailable: readonly unknown[] }>,
): void {
  if (page.unavailable.length === 0) return;
  reportWorkshopFailure(new WorkshopReviewError(
    'REVIEW_DATA_INTEGRITY_FAILED',
    `The review desk page lists ${page.unavailable.length} unverifiable rows by ID only`,
  ), { level: 'warning', boundary: 'http', subsystem: 'review', operation }, request);
}

function listQueue(request: Request): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const query = parseWorkshopReviewQueueQuery(request);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'list_queue', () => runPromise(Effect.gen(function* () {
      const queue = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.listQueue(actor, transaction, query)
      )));
      reportUnavailableDeskRows(request, 'list_queue', queue);
      return noStoreJson(reviewQueueTransportResponseSchemaV1, queue);
    }))));
  }));
}

function listDecisions(request: Request): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopReviewHttpError('NOT_FOUND');
    }
    const query = parseWorkshopReviewDecisionsQuery(request);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'list_decisions', () => runPromise(Effect.gen(function* () {
      const decisions = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.listDecisions(actor, transaction, query)
      )));
      reportUnavailableDeskRows(request, 'list_decisions', decisions);
      // Persistence decoded each row once and the projection checked what it added.
      return workshopValidatedBrowserJsonResponse(
        { schemaVersion: WorkshopReviewProtocolSchemaVersion, data: decisions },
        { headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    }))));
  }));
}

function getSubmission(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    const search = new URL(request.url).searchParams;
    const includeInitialSections = search.get('include') === 'initial-sections';
    if (search.size > 0 && (search.size !== 1 || !includeInitialSections)) {
      return workshopReviewHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respond(request, 'get_submission', () => runPromise(Effect.gen(function* () {
      const detail = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.getSubmission(
          actor,
          transaction,
          parameters.submissionId,
          { includeInitialSections },
        )
      )));
      return workshopValidatedBrowserJsonResponse(
        {
          schemaVersion: reviewSubmissionDetailTransportCodec.schemaVersion,
          data: detail,
        },
        { headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    }))));
  }));
}

function getSubmissionSection(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    const query = parseReviewSubmissionSectionSearch(new URL(request.url).searchParams);
    if (!query) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'get_submission_section', () => runPromise(Effect.gen(function* () {
      const section = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.getSubmissionSection(
          actor,
          transaction,
          parameters.submissionId,
          query,
        )
      )));
      return workshopValidatedBrowserJsonResponse(
        { schemaVersion: reviewSubmissionSectionTransportCodec.schemaVersion, data: section },
        { headers: WORKSHOP_API_NO_STORE_HEADERS },
      );
    }))));
  }));
}

function getSubmissionReadme(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'get_submission_readme', () => runPromise(Effect.gen(function* () {
      const source = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.getSubmissionReadme(actor, transaction, parameters.submissionId)
      )));
      if (source === null) return workshopReviewHttpError('NOT_FOUND');
      return new Response(request.method === 'HEAD' ? null : source, {
        headers: {
          ...REVIEW_README_HEADERS,
          'Content-Length': String(Buffer.byteLength(source, 'utf8')),
        },
      });
    }))));
  }));
}

function getSubmissionEntry(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionEntryParametersSchema));
    if (parameters instanceof Response) return workshopReviewHeadResponse(request, parameters);
    if (!hasNoQueryParameters(request)) {
      return workshopReviewHeadResponse(request, workshopReviewHttpError('INVALID_REQUEST'));
    }
    return workshopReviewHeadResponse(request, (yield* portStep(() => respond(request, 'get_submission_entry', () => runPromise(Effect.gen(function* () {
      const readEntry = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.openSubmissionEntry(
          actor,
          transaction,
          parameters.submissionId,
          parameters.entryId,
        )
      )));
      const entry = yield* portStep(() => readEntry());
      return workshopReviewRawJsonResponse(
        entry,
        {
          headers: {
            ...REVIEW_SOURCE_HEADERS,
            'Content-Disposition': `inline; filename="${parameters.entryId}.json"`,
          },
        },
      );
    }))))));
  }));
}

function getSubmissionStyle(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionStyleParametersSchema));
    if (parameters instanceof Response) return parameters;
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'get_submission_style', () => runPromise(Effect.gen(function* () {
      const source = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.getSubmissionStyle(
          actor,
          transaction,
          parameters.submissionId,
          parameters.path,
        )
      )));
      const filename = parameters.path.slice('assets/'.length);
      return new Response(request.method === 'HEAD' ? null : source, {
        headers: {
          ...REVIEW_SOURCE_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `inline; filename="${filename}"`,
          'Content-Length': String(Buffer.byteLength(source, 'utf8')),
        },
      });
    }))));
  }));
}

function getDiff(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'get_submission_diff', () => runPromise(Effect.gen(function* () {
    return workshopBrowserJsonResponse(
      reviewDiffDataTransportResponseSchemaV2,
      reviewDiffDataTransportCodec.encode((yield* portStep(() => readAsActor(request, (actor, transaction) => (
        workshopReviewReadOperations.getDiff(actor, transaction, parameters.submissionId)
      ))))),
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    );
  }))));
  }));
}

function getRejection(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const parameters = yield* portStep(() => readRoute(params, submissionParametersSchema));
    if (parameters instanceof Response) return parameters;
    if (!hasNoQueryParameters(request)) return workshopReviewHttpError('INVALID_REQUEST');
    return yield* portStep(() => respond(request, 'get_rejection', () => runPromise(Effect.gen(function* () {
    return noStoreJson(
      authorSubmissionRejectionTransportResponseSchemaV1,
      (yield* portStep(() => readAsActor(request, (actor, transaction) => runPromise(Effect.gen(function* () {
    return (
        projectAuthorSubmissionRejectionTransport(
          (yield* portStep(() => workshopReviewReadOperations.getRejection(
            actor,
            transaction,
            parameters.submissionId,
          ))),
        )
      );
  }))))),
    );
  }))));
  }));
}

export const workshopReviewReadHttpHandlers = Object.freeze({
  listQueue,
  listDecisions,
  getSubmission,
  getSubmissionSection,
  getSubmissionReadme,
  getSubmissionEntry,
  getSubmissionStyle,
  getDiff,
  getRejection,
});
