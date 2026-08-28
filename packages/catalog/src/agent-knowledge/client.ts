import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeReadInputSchema,
  agentKnowledgeReadResponseCodec,
  agentKnowledgeSearchInputSchema,
  agentKnowledgeSearchResponseCodec,
  type AgentKnowledgeErrorCode,
  type AgentKnowledgeReadResponse,
  type AgentKnowledgeResult,
  type AgentKnowledgeSearchResponse,
} from './contracts';
import {
  AGENT_KNOWLEDGE_SEARCH_API_PATH,
  parseAgentKnowledgeCanonicalPath,
} from './paths';

export type WikiAgentKnowledgeFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WikiAgentKnowledgeClientOptions = Readonly<{
  origin: string;
  fetch?: WikiAgentKnowledgeFetch;
}>;

export class WikiAgentKnowledgeClientError extends Error {
  readonly code: AgentKnowledgeErrorCode | 'INVALID_RESPONSE';
  readonly status: number | null;

  constructor(
    code: AgentKnowledgeErrorCode | 'INVALID_RESPONSE',
    message: string,
    status: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WikiAgentKnowledgeClientError';
    this.code = code;
    this.status = status;
  }
}

function resolveOrigin(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch (error) {
    throw new TypeError('Wiki knowledge origin must be an absolute URL origin', {
      cause: error,
    });
  }
  if (
    url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
  ) {
    throw new TypeError('Wiki knowledge origin must not include credentials, path, query, or hash');
  }
  return url.origin;
}

function resolveFetch(fetcher?: WikiAgentKnowledgeFetch): WikiAgentKnowledgeFetch {
  return fetcher ?? globalThis.fetch.bind(globalThis);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json() as unknown;
  } catch (error) {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge service returned an invalid response.',
      response.status,
      { cause: error },
    );
  }
}

async function throwResponseError(response: Response, value: unknown): Promise<never> {
  const decoded = agentKnowledgeErrorResponseCodec.safeDecode(value);
  if (decoded.success) {
    throw new WikiAgentKnowledgeClientError(
      decoded.data.data.error.code,
      decoded.data.data.error.message,
      response.status,
    );
  }
  throw new WikiAgentKnowledgeClientError(
    'INVALID_RESPONSE',
    'Wiki knowledge service returned an invalid response.',
    response.status,
    { cause: decoded.error },
  );
}

function assertSearchResultIdentity(
  result: AgentKnowledgeResult,
  expectedVersion: string,
  expectedScope: 'characters' | 'lore' | 'all',
  responseStatus: number,
): void {
  const target = parseAgentKnowledgeCanonicalPath(result.canonicalPath);
  const resultScope = result.kind === 'character' ? 'characters' : 'lore';
  if (
    !target
    || target.kind !== result.kind
    || target.version !== result.version
    || target.version !== expectedVersion
    || target.title !== result.title
    || (expectedScope !== 'all' && expectedScope !== resultScope)
  ) {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge service returned an inconsistent result.',
      responseStatus,
    );
  }
}

export async function searchWikiAgentKnowledge(
  input: unknown,
  options: WikiAgentKnowledgeClientOptions,
  signal?: AbortSignal,
): Promise<AgentKnowledgeSearchResponse> {
  const decodedInput = agentKnowledgeSearchInputSchema.parse(input);
  const origin = resolveOrigin(options.origin);
  const url = new URL(AGENT_KNOWLEDGE_SEARCH_API_PATH, origin);
  url.searchParams.set('query', decodedInput.query);
  url.searchParams.set('scope', decodedInput.scope);
  url.searchParams.set('version', decodedInput.version);
  url.searchParams.set('limit', String(decodedInput.limit));

  const response = await resolveFetch(options.fetch)(url, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });
  const value = await readJson(response);
  if (!response.ok) return throwResponseError(response, value);

  const decoded = agentKnowledgeSearchResponseCodec.safeDecode(value);
  if (
    !decoded.success
    || decoded.data.data.query !== decodedInput.query
    || decoded.data.data.scope !== decodedInput.scope
    || decoded.data.data.version !== decodedInput.version
    || decoded.data.data.results.length > decodedInput.limit
  ) {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge service returned an invalid response.',
      response.status,
      { cause: decoded.success ? undefined : decoded.error },
    );
  }
  for (const result of decoded.data.data.results) {
    assertSearchResultIdentity(
      result,
      decodedInput.version,
      decodedInput.scope,
      response.status,
    );
  }
  return decoded.data;
}

export async function readWikiAgentKnowledge(
  input: unknown,
  options: WikiAgentKnowledgeClientOptions,
  signal?: AbortSignal,
): Promise<AgentKnowledgeReadResponse> {
  const decodedInput = agentKnowledgeReadInputSchema.parse(input);
  const origin = resolveOrigin(options.origin);
  const requestedUrl = new URL(decodedInput.canonicalPath, origin);
  const response = await resolveFetch(options.fetch)(requestedUrl, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'text/markdown' },
    signal,
  });
  const finalUrl = new URL(response.url || requestedUrl.toString());
  const finalTarget = parseAgentKnowledgeCanonicalPath(finalUrl.pathname);
  if (
    finalUrl.origin !== origin
    || finalUrl.search
    || finalUrl.hash
    || !finalTarget
  ) {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge response left the allowed canonical routes.',
      response.status,
    );
  }
  if (!response.ok) {
    throw new WikiAgentKnowledgeClientError(
      response.status === 404 ? 'NOT_AVAILABLE' : 'PROVIDER_UNAVAILABLE',
      'Wiki knowledge content is unavailable.',
      response.status,
    );
  }
  const mediaType = response.headers.get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase();
  if (mediaType !== 'text/markdown') {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge response is not Markdown.',
      response.status,
    );
  }

  return agentKnowledgeReadResponseCodec.encode({
    canonicalPath: finalTarget.canonicalPath,
    markdown: await response.text(),
  });
}
