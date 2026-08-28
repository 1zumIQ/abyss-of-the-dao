import 'server-only';

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchInputSchema,
  type AgentKnowledgeErrorCode,
  type AgentKnowledgeSearchInput,
  type AgentKnowledgeSearchResponse,
} from '@daoyuan/catalog/agent-knowledge';
import {
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
} from '@daoyuan/catalog/versioning/policy';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

import {
  searchWikiAgentCatalogKnowledge,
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

type WikiAgentKnowledgeSearchExecutor = (
  input: AgentKnowledgeSearchInput,
  request?: Request,
) => Promise<AgentKnowledgeSearchResponse>;

export type WikiAgentKnowledgeSearchHttpOptions = Readonly<{
  environment?: Record<string, string | undefined>;
  search?: WikiAgentKnowledgeSearchExecutor;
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

function readSearchInput(url: URL):
  | Readonly<{ status: 'success'; input: AgentKnowledgeSearchInput }>
  | Readonly<{ status: 'invalid-request' }>
  | Readonly<{ status: 'not-available' }> {
  for (const key of url.searchParams.keys()) {
    if (
      !ALLOWED_QUERY_PARAMETERS.has(key)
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
  const decoded = agentKnowledgeSearchInputSchema.safeParse({
    query: url.searchParams.get('query'),
    ...(url.searchParams.has('scope')
      ? { scope: url.searchParams.get('scope') }
      : {}),
    version,
    ...(rawLimit === null ? {} : { limit: Number(rawLimit) }),
  });
  return decoded.success
    ? { status: 'success', input: decoded.data }
    : { status: 'invalid-request' };
}

export async function getWikiAgentKnowledgeSearchResponse(
  request: Request,
  options: WikiAgentKnowledgeSearchHttpOptions = {},
): Promise<Response> {
  let enabled = false;
  try {
    enabled = isAgentFriendlyEnabled(options.environment ?? process.env);
  } catch {
    // Invalid runtime configuration must not accidentally expose Agent output.
  }
  if (!enabled) return notAvailable();

  const decoded = readSearchInput(new URL(request.url));
  if (decoded.status === 'invalid-request') return invalidRequest();
  if (decoded.status === 'not-available') return notAvailable();

  try {
    const response = await (options.search ?? searchWikiAgentCatalogKnowledge)(
      decoded.input,
      request,
    );
    return jsonResponse(response, 200);
  } catch (error) {
    if (error instanceof WikiAgentKnowledgeSearchUnavailableError) {
      return error.reason === 'stale-resource'
        ? errorResponse(
            503,
            'STALE_RESOURCE',
            'Wiki knowledge search resources are stale.',
          )
        : errorResponse(
            503,
            'PROVIDER_UNAVAILABLE',
            'Wiki knowledge search is temporarily unavailable.',
          );
    }
    return errorResponse(
      503,
      'PROVIDER_UNAVAILABLE',
      'Wiki knowledge search is temporarily unavailable.',
    );
  }
}
