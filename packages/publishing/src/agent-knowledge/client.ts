import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeReadInputSchema,
  agentKnowledgeReadResponseCodec,
  agentKnowledgeSearchPageInputSchema,
  agentKnowledgeSearchPageResponseCodec,
  type AgentKnowledgeErrorCode,
  type AgentKnowledgeReadResponse,
  type AgentKnowledgeResult,
  type AgentKnowledgeSearchPageResponse,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  AGENT_KNOWLEDGE_SEARCH_PAGE_API_PATH,
  parseAgentKnowledgeCanonicalPath,
} from './paths';
import {
  decodeAgentKnowledgeSearchCursor,
  matchesAgentKnowledgeSearchCursor,
  type AgentKnowledgeSearchCursor,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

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

function readJson(response: Response): Effect.Effect<unknown, unknown> {
  return portStep((): Promise<unknown> => response.json()).pipe(Effect.mapError((error) => new WikiAgentKnowledgeClientError(
    'INVALID_RESPONSE',
    'Wiki knowledge service returned an invalid response.',
    response.status,
    { cause: error },
  )));
}

function responseError(response: Response, value: unknown): WikiAgentKnowledgeClientError {
  const decoded = agentKnowledgeErrorResponseCodec.safeDecode(value);
  if (decoded.success) {
    return new WikiAgentKnowledgeClientError(
      decoded.data.data.error.code,
      decoded.data.data.error.message,
      response.status,
    );
  }
  return new WikiAgentKnowledgeClientError(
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
    || (result.kind === 'lore' && target.kind === 'lore' && target.category !== result.category)
    || (expectedScope !== 'all' && expectedScope !== resultScope)
  ) {
    throw new WikiAgentKnowledgeClientError(
      'INVALID_RESPONSE',
      'Wiki knowledge service returned an inconsistent result.',
      responseStatus,
    );
  }
}

export function searchWikiAgentKnowledge(
  input: unknown,
  options: WikiAgentKnowledgeClientOptions,
  signal?: AbortSignal,
): Promise<AgentKnowledgeSearchPageResponse> {
  return runPromise(Effect.gen(function* () {
    const decodedInput = agentKnowledgeSearchPageInputSchema.parse(input);
    let cursor: AgentKnowledgeSearchCursor | undefined;
    if (decodedInput.cursor !== undefined) {
      try {
        cursor = decodeAgentKnowledgeSearchCursor(decodedInput.cursor);
        if (!matchesAgentKnowledgeSearchCursor(cursor, decodedInput)) {
          throw new TypeError('Mismatched Wiki search continuation');
        }
      } catch (error) {
        throw new WikiAgentKnowledgeClientError(
          'INVALID_REQUEST', 'Invalid Wiki knowledge search continuation.', null, { cause: error },
        );
      }
    }
    const origin = resolveOrigin(options.origin);
    const url = new URL(AGENT_KNOWLEDGE_SEARCH_PAGE_API_PATH, origin);
    url.searchParams.set('query', decodedInput.query);
    url.searchParams.set('scope', decodedInput.scope);
    url.searchParams.set('version', decodedInput.version);
    url.searchParams.set('limit', String(decodedInput.limit));
    if (decodedInput.cursor !== undefined) url.searchParams.set('cursor', decodedInput.cursor);

    const response = yield* portStep(() => resolveFetch(options.fetch)(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    }));
    const value = yield* readJson(response);
    if (!response.ok) return yield* Effect.fail(responseError(response, value));

    const decoded = agentKnowledgeSearchPageResponseCodec.safeDecode(value);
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
    const page = decoded.data.data;
    const offset = cursor?.offset ?? 0;
    try {
      const end = offset + page.results.length;
      if (
        (cursor !== undefined && offset >= page.total)
        || page.results.length !== Math.min(decodedInput.limit, page.total - offset)
        || new Set(page.results.map(({ canonicalPath }) => canonicalPath)).size !== page.results.length
        || (page.nextCursor === null) !== (end === page.total)
      ) {
        throw new TypeError('Inconsistent Wiki search page');
      }
      if (page.nextCursor !== null) {
        const next = decodeAgentKnowledgeSearchCursor(page.nextCursor);
        if (
          !matchesAgentKnowledgeSearchCursor(next, decodedInput)
          || next.offset !== end
          || (cursor && (
            next.searchRevision !== cursor.searchRevision
            || JSON.stringify(next.resources) !== JSON.stringify(cursor.resources)
          ))
        ) {
          throw new TypeError('Inconsistent Wiki search continuation');
        }
      }
    } catch (error) {
      throw new WikiAgentKnowledgeClientError(
        'INVALID_RESPONSE',
        'Wiki knowledge service returned an inconsistent page.',
        response.status,
        { cause: error },
      );
    }
    return decoded.data;
  }));
}

export function readWikiAgentKnowledge(
  input: unknown,
  options: WikiAgentKnowledgeClientOptions,
  signal?: AbortSignal,
): Promise<AgentKnowledgeReadResponse> {
  return runPromise(Effect.gen(function* () {
    const decodedInput = agentKnowledgeReadInputSchema.parse(input);
    const origin = resolveOrigin(options.origin);
    const requestedUrl = new URL(decodedInput.canonicalPath, origin);
    const response = yield* portStep(() => resolveFetch(options.fetch)(requestedUrl, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'text/markdown' },
      signal,
    }));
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
      markdown: yield* portStep(() => response.text()),
    });
  }));
}
