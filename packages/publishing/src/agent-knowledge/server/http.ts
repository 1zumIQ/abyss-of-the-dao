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
import { DEFAULT_VERSION_KEY, PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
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
const ALLOWED_QUERY_PARAMETERS = new Set([
  'query',
  'scope',
  'version',
  'limit',
]);
const publishedVersions = new Set<string>(PUBLISHED_VERSION_KEYS);

type AgentKnowledgeSearchAvailability = Readonly<{
  /** Whether the deployment serves Agent output; a throw counts as disabled. */
  isEnabled(): boolean;
}>;

export type AgentKnowledgeSearchHttpOptions = AgentKnowledgeSearchAvailability & Readonly<{
  search: (
    input: AgentKnowledgeSearchInput,
    request?: Request,
  ) => Promise<AgentKnowledgeSearchResponse>;
}>;

export type AgentKnowledgeSearchPageHttpOptions = AgentKnowledgeSearchAvailability & Readonly<{
  search: (
    input: AgentKnowledgeSearchPageInput,
    request?: Request,
  ) => Promise<AgentKnowledgeSearchPageResponse>;
}>;

function jsonResponse(value: unknown, status: number): Response {
  return Response.json(value, {
    status,
    headers: NO_STORE_HEADERS,
  });
}

function errorResponse(
  status: 400 | 404 | 503,
  code: AgentKnowledgeErrorCode,
  message: string,
): Response {
  return jsonResponse(agentKnowledgeErrorResponseCodec.encode({
    error: { code, message },
  }), status);
}

function invalidRequest(): Response {
  return errorResponse(400, 'INVALID_REQUEST', 'Invalid Wiki knowledge search request.');
}

function notAvailable(): Response {
  return errorResponse(404, 'NOT_AVAILABLE', 'Wiki knowledge search is not available.');
}

function readSearchInput(url: URL, paginated: boolean):
  | Readonly<{ status: 'success'; input: AgentKnowledgeSearchPageInput }>
  | Readonly<{ status: 'invalid-request' }>
  | Readonly<{ status: 'not-available' }> {
  for (const key of url.searchParams.keys()) {
    if (
      (!ALLOWED_QUERY_PARAMETERS.has(key) && !(paginated && key === 'cursor'))
      || url.searchParams.getAll(key).length !== 1
    ) {
      return { status: 'invalid-request' };
    }
  }

  const version = url.searchParams.get('version') ?? DEFAULT_VERSION_KEY;
  if (!publishedVersions.has(version)) return { status: 'not-available' };

  const rawLimit = url.searchParams.get('limit');
  if (
    rawLimit !== null
    && (
      !/^\d+$/u.test(rawLimit)
      || String(Number(rawLimit)) !== rawLimit
    )
  ) {
    return { status: 'invalid-request' };
  }
  const schema = paginated ? agentKnowledgeSearchPageInputSchema : agentKnowledgeSearchInputSchema;
  const decoded = schema.safeParse({
    query: url.searchParams.get('query'),
    ...(url.searchParams.has('scope')
      ? { scope: url.searchParams.get('scope') }
      : {}),
    version,
    ...(rawLimit === null ? {} : { limit: Number(rawLimit) }),
    ...(url.searchParams.has('cursor') ? { cursor: url.searchParams.get('cursor') } : {}),
  });
  return decoded.success
    ? { status: 'success', input: decoded.data }
    : { status: 'invalid-request' };
}

function searchFailureResponse(error: unknown): Response {
  if (error instanceof WikiAgentKnowledgeSearchInvalidCursorError) return invalidRequest();
  if (error instanceof WikiAgentKnowledgeSearchUnavailableError && error.reason === 'stale-resource') {
    return errorResponse(
      503,
      'STALE_RESOURCE',
      'Wiki knowledge search resources are stale.',
    );
  }
  return errorResponse(
    503,
    'PROVIDER_UNAVAILABLE',
    'Wiki knowledge search is temporarily unavailable.',
  );
}

function getSearchResponse(
  request: Request,
  options: AgentKnowledgeSearchHttpOptions | AgentKnowledgeSearchPageHttpOptions,
  paginated: boolean,
): Promise<Response> {
  return runPromise(Effect.suspend(() => {
    let enabled = false;
    try {
      enabled = options.isEnabled();
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Invalid runtime configuration must not accidentally expose Agent output.
    } catch {}
    if (!enabled) return Effect.succeed(notAvailable());

    const decoded = readSearchInput(new URL(request.url), paginated);
    if (decoded.status === 'invalid-request') return Effect.succeed(invalidRequest());
    if (decoded.status === 'not-available') return Effect.succeed(notAvailable());

    return portStep((): Promise<AgentKnowledgeSearchResponse | AgentKnowledgeSearchPageResponse> => (
      options.search(decoded.input, request)
    )).pipe(Effect.match({
      onSuccess: (response) => jsonResponse(response, 200),
      onFailure: searchFailureResponse,
    }));
  }));
}

export function getAgentKnowledgeSearchResponse(
  request: Request,
  options: AgentKnowledgeSearchHttpOptions,
): Promise<Response> {
  return getSearchResponse(request, options, false);
}

export function getAgentKnowledgeSearchPageResponse(
  request: Request,
  options: AgentKnowledgeSearchPageHttpOptions,
): Promise<Response> {
  return getSearchResponse(request, options, true);
}
