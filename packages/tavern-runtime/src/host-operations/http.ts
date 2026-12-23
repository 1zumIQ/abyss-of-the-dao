import { isLoopbackHostname } from '@daoyuan/schema/origin';
import { WorkshopTavernHostError, readAbortReason } from './errors';
import { isHostRecord as isRecord } from './values';


function persistenceFailure(
  reason: ConstructorParameters<typeof WorkshopTavernHostError>[0],
  message: string,
  pathname: string,
  startedAt: number,
  options?: ErrorOptions,
  providerStatus?: number,
  response?: TavernResponseFacts,
): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(reason, message, options, providerStatus), {
    request: {
      method: 'POST',
      pathname,
      elapsedMs: Math.round(performance.now() - startedAt),
      ...(response === undefined ? {} : { response }),
    },
  });
}

/**
 * What one response body has done so far, for timeout diagnostics. Times are
 * readings of the observer's clock (`performance.now()` unless it carries its
 * own `now`) and sizes are counts: it carries framing facts,
 * never body content. `postTavernJson` keeps updating the same object while
 * the body downloads and parses, so a holder can read it while the request is
 * still unsettled.
 */
export type TavernBodyProgress = {
  /** `content-length`; the encoded size when SillyTavern compresses the body. */
  declaredBytes?: number;
  /** The `content-encoding` token, or `other` for a value that is not a plain token list. */
  encoding?: string;
  /**
   * SillyTavern's `X-Response-Time`: how long its handler ran before the
   * response began, which separates server work from waiting before and after it.
   */
  serverMs?: number;
  /** Decoded bytes delivered so far. Absent when the body is not read as a stream. */
  receivedBytes?: number;
  lastChunkAt?: number;
  /** The body finished downloading, which is when parsing starts. */
  downloadedAt?: number;
  parsedAt?: number;
};

/** Called once the response headers arrive, with the progress object that stays live. */
/**
 * Receives a response's body progress. It may carry the clock the progress
 * times are read from, so they compare with its owner's other timings; the
 * default is `performance.now()`.
 */
export type TavernResponseObserver = ((progress: TavernBodyProgress) => void) & Readonly<{ now?: () => number }>;

const systemNow = (): number => performance.now();

function readFramingHeaders(response: Record<string, unknown>): TavernBodyProgress {
  const headers = response.headers;
  const get = isRecord(headers) ? headers.get : undefined;
  if (typeof get !== 'function') return {};
  try {
    const length: unknown = get.call(headers, 'content-length');
    const encoding: unknown = get.call(headers, 'content-encoding');
    const serverTime: unknown = get.call(headers, 'x-response-time');
    const token = typeof encoding === 'string' ? encoding.trim().toLowerCase() : '';
    const serverMs = typeof serverTime === 'string' ? /^(\d{1,9}(?:\.\d{1,6})?)ms$/u.exec(serverTime.trim()) : null;
    return {
      ...(typeof length === 'string' && /^\d{1,15}$/u.test(length) ? { declaredBytes: Number(length) } : {}),
      ...(token === '' ? {} : { encoding: /^[a-z0-9, -]{1,32}$/u.test(token) ? token : 'other' }),
      ...(serverMs === null ? {} : { serverMs: Math.round(Number(serverMs[1])) }),
    };
  } catch {
    // Framing only adds evidence; a response that hides it still decodes or fails on its own.
    return {};
  }
}

/**
 * What a 2xx response that did not decode looked like, without its content:
 * status, media type, framing, how much arrived, and the class of the first
 * and last non-whitespace characters. An empty body, a markup page, a body
 * that stops inside a value and binary bytes each leave a different shape.
 */
type TavernResponseFacts = Readonly<{
  status?: number;
  /** The media type token, or `other` for a value that is not a plain type/subtype. */
  contentType?: string;
  /** The fetch followed a redirect, so the body is not the endpoint's own. */
  redirected?: true;
  declaredBytes?: number;
  encoding?: string;
  receivedBytes?: number;
  /** UTF-16 length of the decoded text; absent when the body was not read as text. */
  chars?: number;
  first?: CharacterClass;
  last?: CharacterClass;
}>;

type CharacterClass =
  | 'none' | 'brace' | 'bracket' | 'quote' | 'angle' | 'digit' | 'letter' | 'bom' | 'binary' | 'other';

function characterClass(character: string | undefined): CharacterClass {
  if (character === undefined) return 'none';
  if (character === '{' || character === '}') return 'brace';
  if (character === '[' || character === ']') return 'bracket';
  if (character === '"') return 'quote';
  if (character === '<' || character === '>') return 'angle';
  if (character === '\uFEFF') return 'bom';
  if (/^[0-9-]$/u.test(character)) return 'digit';
  if (/^[a-z]$/iu.test(character)) return 'letter';
  // TextDecoder replaces bytes that are not UTF-8, such as an undecoded gzip body.
  if (character === '\uFFFD' || /^[\u0000-\u001F\u007F]$/u.test(character)) return 'binary';
  return 'other';
}

const isJsonSpace = (character: string | undefined) => (
  character === ' ' || character === '\t' || character === '\n' || character === '\r'
);

function describeText(text: string): Pick<TavernResponseFacts, 'chars' | 'first' | 'last'> {
  let start = 0;
  while (start < text.length && isJsonSpace(text[start])) start += 1;
  let end = text.length - 1;
  while (end >= start && isJsonSpace(text[end])) end -= 1;
  return {
    chars: text.length,
    first: characterClass(text[start]),
    last: characterClass(end >= start ? text[end] : undefined),
  };
}

function readContentType(response: Record<string, unknown>): Pick<TavernResponseFacts, 'contentType'> {
  const headers = response.headers;
  const get = isRecord(headers) ? headers.get : undefined;
  if (typeof get !== 'function') return {};
  try {
    const value: unknown = get.call(headers, 'content-type');
    if (typeof value !== 'string') return {};
    const token = value.split(';', 1)[0]!.trim().toLowerCase();
    return { contentType: /^[a-z0-9!#$&^_.+-]{1,64}\/[a-z0-9!#$&^_.+-]{1,64}$/u.test(token) ? token : 'other' };
  } catch {
    // The media type only adds evidence to a failure the caller already has.
    return {};
  }
}

function describeResponse(
  response: Record<string, unknown>,
  progress: TavernBodyProgress,
  text?: string,
): TavernResponseFacts {
  const status = response.status;
  return {
    ...(typeof status === 'number' && Number.isInteger(status) ? { status } : {}),
    ...readContentType(response),
    ...(response.redirected === true ? { redirected: true as const } : {}),
    ...(progress.declaredBytes === undefined ? {} : { declaredBytes: progress.declaredBytes }),
    ...(progress.encoding === undefined ? {} : { encoding: progress.encoding }),
    ...(progress.receivedBytes === undefined ? {} : { receivedBytes: progress.receivedBytes }),
    ...(text === undefined ? {} : describeText(text)),
  };
}

/**
 * Reads the body chunk by chunk, so a stalled download shows how many bytes
 * arrived. A null body (a 204, for example) is empty text. A response
 * without a body stream returns undefined: only its single `json()` call can
 * read it, which cannot separate download from parse.
 */
async function readBodyText(
  response: Record<string, unknown>,
  progress: TavernBodyProgress,
  now: () => number,
): Promise<string | undefined> {
  const stream = response.body;
  if (stream === null) return '';
  const getReader = isRecord(stream) ? stream.getReader : undefined;
  if (typeof getReader !== 'function') return undefined;
  const reader = getReader.call(stream) as {
    read(): Promise<{ done: boolean; value?: unknown }>;
  };
  // The default decoder drops one leading byte order mark, as response.json() does.
  const decoder = new TextDecoder();
  const parts: string[] = [];
  progress.receivedBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!ArrayBuffer.isView(value)) {
      throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern response body chunk is not binary');
    }
    progress.receivedBytes += value.byteLength;
    progress.lastChunkAt = now();
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  progress.downloadedAt = now();
  return parts.join('');
}

export async function postTavernJson(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  onResponse?: TavernResponseObserver,
  onSubmissionStarted?: () => void,
): Promise<unknown> {
  const startedAt = performance.now();
  const now = onResponse?.now ?? systemNow;
  const response = await postTavern(
    sourceWindow,
    context,
    pathname,
    body,
    signal,
    onSubmissionStarted,
  );
  const progress = readFramingHeaders(response);
  // Separates waiting for SillyTavern from reading and parsing its body.
  onResponse?.(progress);
  if (typeof response.json !== 'function') {
    throw persistenceFailure('host-response-invalid', 'SillyTavern persistence was not confirmed', pathname, startedAt);
  }
  const bodyFailure = (cause: unknown): unknown => {
    // Cancelling a read also interrupts its body; its owner's reason says why.
    if (signal?.aborted === true) return readAbortReason(signal);
    if (cause instanceof WorkshopTavernHostError) return cause;
    // A body stream that errors (a dropped connection, a length mismatch) is a
    // failed transfer, not undecodable JSON.
    return persistenceFailure(
      'host-request-failed', 'SillyTavern response body was interrupted', pathname, startedAt, { cause },
      undefined, describeResponse(response, progress),
    );
  };
  let text: string | undefined;
  try {
    text = await readBodyText(response, progress, now);
  } catch (cause) {
    throw bodyFailure(cause);
  }
  if (text === undefined) {
    try {
      return await (response.json as () => Promise<unknown>).call(response);
    } catch (cause) {
      // Matched by name: json() belongs to the host realm and rejects with its errors.
      const name = isRecord(cause) ? cause.name : undefined;
      if (signal?.aborted === true || name === 'TypeError') throw bodyFailure(cause);
      // A SyntaxError's message can quote the body, so only the response facts are kept.
      throw persistenceFailure(
        'host-json-invalid', 'SillyTavern response JSON is invalid', pathname, startedAt,
        name === 'SyntaxError' ? undefined : { cause }, undefined, describeResponse(response, progress),
      );
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- The parser's message can quote the body, so only its shape is kept.
    throw persistenceFailure(
      'host-json-invalid', 'SillyTavern response JSON is invalid', pathname, startedAt,
      undefined, undefined, describeResponse(response, progress, text),
    );
  }
  progress.parsedAt = now();
  return parsed;
}

export async function postTavern(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  onSubmissionStarted?: () => void,
): Promise<Record<string, unknown>> {
  const fetch = (sourceWindow as Window & Record<string, unknown>).fetch;
  const getRequestHeaders = context.getRequestHeaders;
  if (typeof fetch !== 'function' || typeof getRequestHeaders !== 'function') {
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern persistence reader is unavailable');
  }
  const rawHeaders: unknown = getRequestHeaders.call(context);
  if (
    !isRecord(rawHeaders)
    || Object.values(rawHeaders).some((value) => typeof value !== 'string')
  ) {
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern persistence reader is unavailable');
  }
  const headers = Object.fromEntries(Object.entries(rawHeaders)) as Record<
    string,
    string
  >;
  // On loopback, SillyTavern's streaming compression can spend the entire
  // deadline waiting for Node to produce chunks. Fetch sets Accept-Encoding
  // to identity for Range requests. POST ignores Range and returns the full
  // document (RFC 9110 §14.2). Keep compression for remote hosts.
  const { protocol, hostname } = sourceWindow.location ?? {};
  const localRead = (protocol === 'http:' || protocol === 'https:')
    && hostname !== undefined && isLoopbackHostname(hostname)
    && (pathname === '/api/characters/get' || pathname === '/api/settings/get' || pathname === '/api/worldinfo/get');
  if (localRead) headers.Range = 'bytes=0-';
  const request: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    cache: 'no-cache',
    ...(signal ? { signal } : {}),
  };
  // Preparation can still fail without submitting. Once fetch is invoked its
  // failure cannot prove that the server did not commit the mutation.
  onSubmissionStarted?.();
  const startedAt = performance.now();
  let response: unknown;
  try {
    response = await fetch.call(sourceWindow, pathname, request);
  } catch (cause) {
    // A cancelled request is its owner's ending or deadline, not a host failure.
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- The abort reason is why the request failed; the caught AbortError only repeats it.
    if (signal?.aborted === true) throw readAbortReason(signal);
    throw persistenceFailure('host-request-failed', 'SillyTavern request failed', pathname, startedAt, { cause });
  }
  if (localRead && isRecord(response) && response.status === 206) {
    throw persistenceFailure(
      'host-response-invalid', 'SillyTavern returned a partial document', pathname, startedAt, undefined, 206,
    );
  }
  if (
    !isRecord(response)
    || response.ok !== true
  ) {
    const status = isRecord(response) && typeof response.status === 'number'
      && Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
      ? response.status : undefined;
    throw persistenceFailure(
      status === undefined ? 'host-response-invalid' : 'host-http-error',
      'SillyTavern persistence was not confirmed', pathname, startedAt, undefined, status,
    );
  }
  return response;
}
