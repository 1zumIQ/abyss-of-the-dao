import 'server-only';

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchInputSchema,
  agentKnowledgeSearchPageInputSchema,
  type AgentKnowledgeErrorCode,
  type AgentKnowledgeSearchInput,
  type AgentKnowledgeSearchPageInput,
  type AgentKnowledgeSearchPageResponse,
  type AgentKnowledgeSearchResponse,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  WikiAgentKnowledgeSearchInvalidCursorError,
  WikiAgentKnowledgeSearchUnavailableError,
} from './search';

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'CDN-Cache-Control': 'no-store',
});
/**
 * Records why a search has no answer and returns the ID its 503 carries. A
 * continuation older than the published catalog is a warning.
 */
export type AgentKnowledgeFailureReporter = (error: unknown, level: 'error' | 'warning') => string;

type AgentKnowledgeSearchDeployment = Readonly<{
  /** Whether the deployment serves Agent output. */
  isEnabled(): boolean;
  reportFailure: AgentKnowledgeFailureReporter;
}>;

export type AgentKnowledgeSearchHttpOptions = AgentKnowledgeSearchDeployment & Readonly<{
  search: (
    input: AgentKnowledgeSearchInput,
    request?: Request,
  ) => Promise<AgentKnowledgeSearchResponse>;
}>;

export type AgentKnowledgeSearchPageHttpOptions = AgentKnowledgeSearchDeployment & Readonly<{
  search: (
    input: AgentKnowledgeSearchPageInput,
    request?: Request,
  ) => Promise<AgentKnowledgeSearchPageResponse>;
}>;

function jsonResponse(value: unknown, status: number, failureId?: string): Response {
  return Response.json(value, {
    status,
    headers: { ...NO_STORE_HEADERS, ...(failureId === undefined ? {} : { [FAILURE_ID_HEADER]: failureId }) },
  });
}

function errorResponse(
  status: 400 | 404 | 503,
  code: AgentKnowledgeErrorCode,
  message: string,
  failureId?: string,
): Response {
  return jsonResponse(agentKnowledgeErrorResponseCodec.encode({
    error: { code, message },
  }), status, failureId);
}

/** Names the parameter at fault, from the schema's own names and never from the request's. */
function invalidRequest(parameter?: string): Response {
  return errorResponse(400, 'INVALID_REQUEST', parameter === undefined
    ? 'Invalid Wiki knowledge search request: unknown or repeated parameter.'
    : `Invalid Wiki knowledge search request: ${parameter}.`);
}

function notAvailable(): Response {
  return errorResponse(404, 'NOT_AVAILABLE', 'Wiki knowledge search is not available.');
}

function readSearchInput(url: URL, paginated: boolean):
  | Readonly<{ status: 'success'; input: AgentKnowledgeSearchPageInput }>
  | Readonly<{ status: 'invalid-request'; parameter?: string }>
  | Readonly<{ status: 'not-available' }> {
  const schema = paginated ? agentKnowledgeSearchPageInputSchema : agentKnowledgeSearchInputSchema;
  for (const key of url.searchParams.keys()) {
    if (!Object.hasOwn(schema.shape, key) || url.searchParams.getAll(key).length !== 1) {
      return { status: 'invalid-request' };
    }
  }

  const parameters = Object.fromEntries(url.searchParams);
  // An unpublished version is missing content, not a malformed request.
  if (!schema.shape.version.safeParse(parameters.version).success) return { status: 'not-available' };

  const rawLimit = parameters.limit;
  if (
    rawLimit !== undefined
    && (
      !/^\d+$/u.test(rawLimit)
      || String(Number(rawLimit)) !== rawLimit
    )
  ) {
    return { status: 'invalid-request', parameter: 'limit' };
  }
  const decoded = schema.safeParse({
    ...parameters,
    ...(rawLimit === undefined ? {} : { limit: Number(rawLimit) }),
  });
  if (decoded.success) return { status: 'success', input: decoded.data };
  // The keys were checked against the schema, so an issue names one of its fields.
  return { status: 'invalid-request', parameter: String(decoded.error.issues[0]?.path[0]) };
}

function searchFailureResponse(
  error: unknown,
  request: Request,
  reportFailure: AgentKnowledgeFailureReporter,
): Response {
  if (error instanceof WikiAgentKnowledgeSearchInvalidCursorError) return invalidRequest('cursor');
  const stale = error instanceof WikiAgentKnowledgeSearchUnavailableError && error.reason === 'stale-resource';
  // A search its client abandoned did not fail; nobody reads this response.
  const failureId = request.signal.aborted ? undefined : reportFailure(error, stale ? 'warning' : 'error');
  return stale
    ? errorResponse(503, 'STALE_RESOURCE', 'Wiki knowledge search resources are stale.', failureId)
    : errorResponse(503, 'PROVIDER_UNAVAILABLE', 'Wiki knowledge search is temporarily unavailable.', failureId);
}

const respondToSearch = Effect.fn('publishing.agent-knowledge.respond')(function* (
  request: Request,
  options: AgentKnowledgeSearchHttpOptions | AgentKnowledgeSearchPageHttpOptions,
  paginated: boolean,
) {
  if (!options.isEnabled()) return notAvailable();

  const decoded = readSearchInput(new URL(request.url), paginated);
  if (decoded.status === 'invalid-request') return invalidRequest(decoded.parameter);
  if (decoded.status === 'not-available') return notAvailable();

  return yield* portStep((): Promise<AgentKnowledgeSearchResponse | AgentKnowledgeSearchPageResponse> => (
    options.search(decoded.input, request)
  )).pipe(Effect.match({
    onSuccess: (response) => jsonResponse(response, 200),
    onFailure: (error) => searchFailureResponse(error, request, options.reportFailure),
  }));
});

export function getAgentKnowledgeSearchResponse(
  request: Request,
  options: AgentKnowledgeSearchHttpOptions,
): Promise<Response> {
  return runPromise(respondToSearch(request, options, false));
}

export function getAgentKnowledgeSearchPageResponse(
  request: Request,
  options: AgentKnowledgeSearchPageHttpOptions,
): Promise<Response> {
  return runPromise(respondToSearch(request, options, true));
}
