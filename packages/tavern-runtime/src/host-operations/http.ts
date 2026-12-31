import type { WorkshopTavernFailureEvidence } from '@daoyuan/domain/tavern';
import { isLoopbackHostname } from '@daoyuan/schema/origin';
import { WorkshopTavernHostError, readAbortReason } from './errors';
import { isHostRecord as isRecord, readProperty } from './values';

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
export type TavernBodyProgress = Pick<ResponseEvidence, 'declaredBytes' | 'receivedBytes' | 'serverMs'> & {
  /** The `content-encoding` token, or `other` for a value that is not a plain token list. */
  encoding?: string;
  lastChunkAt?: number;
  /** The body finished downloading, which is when parsing starts. */
  downloadedAt?: number;
  parsedAt?: number;
};

/**
 * Receives a response's body progress. It may carry the clock the progress
 * times are read from, so they compare with its owner's other timings; the
 * default is `performance.now()`.
 */
export type TavernResponseObserver = ((progress: TavernBodyProgress) => void) & Readonly<{ now?: () => number }>;

const systemNow = (): number => performance.now();

function readFramingHeaders(response: Record<string, unknown>): TavernBodyProgress {
  try {
    const headers = response.headers;
    const get = isRecord(headers) ? headers.get : undefined;
    if (typeof get !== 'function') return {};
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
type RequestEvidence = Extract<WorkshopTavernFailureEvidence['hostRequest'], { status: 'recorded' }>;
type ResponseEvidence = RequestEvidence['response'];
type TavernResponseFacts = Readonly<ResponseEvidence & Pick<TavernBodyProgress, 'encoding'>>;
type BodyFailure = Pick<ResponseEvidence, 'failure' | 'readerError' | 'position' | 'chars' | 'first' | 'last'>;
type CharacterClass = NonNullable<ResponseEvidence['first']>;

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

function describeText(text: string) {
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
  try {
    const headers = response.headers;
    const get = isRecord(headers) ? headers.get : undefined;
    if (typeof get !== 'function') return {};
    const value: unknown = get.call(headers, 'content-type');
    if (typeof value !== 'string') return {};
    const token = value.split(';', 1)[0]!.trim().toLowerCase();
    switch (token) {
      case 'application/json': case 'text/html': case 'text/plain': case 'application/octet-stream':
        return { contentType: token };
      default: return { contentType: 'other' };
    }
  } catch {
    // The media type only adds evidence to a failure the caller already has.
    return {};
  }
}

// A SyntaxError may quote private data. Keep only a numeric offset from
// engines that provide one, and never infer a truncated transfer from syntax.
function syntaxPosition(message: unknown): number | undefined {
  const match = typeof message === 'string' ? / at position (\d{1,12})(?: \(line \d+ column \d+\))?$/u.exec(message) : null;
  return match === null ? undefined : Number(match[1]);
}

function describeInvalidJson(text: string, error: unknown): BodyFailure {
  const shape = describeText(text);
  const message = readProperty(error, 'message');
  const position = syntaxPosition(message);
  const failure = shape.chars === 0 ? 'empty-body'
    : shape.first === 'none' ? 'blank-body'
    : shape.first === 'angle' ? 'markup'
    : shape.first === 'binary' ? 'binary'
    : position === text.length || message === 'Unexpected end of JSON input' || message === 'JSON Parse error: Unexpected EOF'
      ? 'unexpected-end'
    : 'invalid-json';
  return { ...shape, failure, ...(position !== undefined && position <= text.length ? { position } : {}) };
}

/** Cross-realm errors are identified by name. Only fixed labels belong on the wire. */
function describeReaderError(error: unknown): Pick<ResponseEvidence, 'readerError' | 'position'> {
  const readerError = readProperty(error, 'name');
  switch (readerError) {
    case 'SyntaxError': return { readerError, position: syntaxPosition(readProperty(error, 'message')) };
    case 'TypeError': case 'RangeError': case 'AbortError': return { readerError };
    default: return { readerError: 'other' };
  }
}

/** Consume exactly one stream. An empty or broken stream never falls back to another reader. */
async function readBodyText(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  progress: TavernBodyProgress,
  now: () => number,
): Promise<string | undefined> {
  // The default decoder drops one leading byte order mark, as response.json() does.
  const decoder = new TextDecoder();
  const parts: string[] = [];
  progress.receivedBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!ArrayBuffer.isView(value)) return undefined;
    progress.receivedBytes += value.byteLength;
    progress.lastChunkAt = now();
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join('');
}

/** A null stream can still have a lazy reader on the instance or its class.
 * Prefer text for diagnostics when both readers are supplied together. */
function suppliesText(response: Record<string, unknown>): boolean {
  if (Object.hasOwn(response, 'text')) return true;
  if (Object.hasOwn(response, 'json')) return false;
  const prototype: unknown = Object.getPrototypeOf(response);
  return isRecord(prototype) && Object.hasOwn(prototype, 'text');
}

export async function postTavernJson(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: RequestEvidence['pathname'],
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
  const bodyUsed = readProperty(response, 'bodyUsed') === true;
  const status = readProperty(response, 'status');
  let stream: unknown;
  let locked = false;
  let reader: ResponseEvidence['reader'] = 'none';
  const failed = (
    reason: 'host-response-invalid' | 'host-json-invalid' | 'host-request-failed',
    message: string,
    facts: BodyFailure,
    options?: ErrorOptions,
  ) => persistenceFailure(reason, message, pathname, startedAt, options, undefined, {
    ...(typeof status === 'number' && Number.isInteger(status) ? { status } : {}),
    ...readContentType(response),
    ...(readProperty(response, 'redirected') === true ? { redirected: true } : {}),
    ...(progress.declaredBytes === undefined ? {} : { declaredBytes: progress.declaredBytes }),
    ...(progress.encoding === undefined ? {} : { encoding: progress.encoding }),
    ...(progress.serverMs === undefined ? {} : { serverMs: progress.serverMs }),
    ...(progress.receivedBytes === undefined ? {} : { receivedBytes: progress.receivedBytes }),
    ...(Object.hasOwn(response, 'json') ? { ownJson: true } : {}),
    ...(Object.hasOwn(response, 'text') ? { ownText: true } : {}),
    ...(bodyUsed ? { bodyUsed: true } : {}),
    ...(locked ? { locked: true } : {}),
    bodyKind: stream === null ? 'null' : reader === 'stream' ? 'stream' : 'unavailable',
    reader, ...facts,
  });

  if (status === 204 || status === 205) {
    if (signal?.aborted) throw readAbortReason(signal);
    stream = readProperty(response, 'body');
    throw failed('host-json-invalid', 'SillyTavern returned no content', { failure: 'no-content', ...describeText('') });
  }
  let value: unknown;
  try {
    // Stream access is part of the transfer. A rejected access must not
    // silently switch a durable read to a different document.
    stream = response.body;
    const getReader = isRecord(stream) ? stream.getReader : undefined;
    if (typeof getReader === 'function') {
      locked = readProperty(stream, 'locked') === true;
      reader = 'stream';
      value = await readBodyText(getReader.call(stream) as ReadableStreamDefaultReader<Uint8Array>, progress, now);
    } else {
      // Hosts predating the stream API already supply the document via json().
      const json = readProperty(response, 'json');
      const text = stream === null || typeof json !== 'function' ? readProperty(response, 'text') : undefined;
      if (typeof text === 'function' && (typeof json !== 'function' || suppliesText(response))) {
        reader = 'text';
        value = await text.call(response);
      } else if (typeof json === 'function') {
        reader = 'json';
        value = await json.call(response);
      }
    }
  } catch (cause) {
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- The owner supplies the reason for a cancelled read.
    if (signal?.aborted) throw readAbortReason(signal);
    const facts = describeReaderError(cause);
    // Only transfer failures qualify for the runtime's transient read retry.
    const transfer = reader === 'none' || reader === 'stream'
      || facts.readerError === 'TypeError' || facts.readerError === 'AbortError';
    const reason = transfer ? 'host-request-failed' : reader === 'json' ? 'host-json-invalid' : 'host-response-invalid';
    // SyntaxError can quote the response. Retain the original cause of other
    // host failures in the host reporter, as for a rejected fetch.
    throw failed(reason,
      transfer ? 'SillyTavern response body was interrupted' : 'SillyTavern response reader rejected',
      { failure: transfer ? 'interrupted' : 'reader-rejected', ...facts },
      facts.readerError === 'SyntaxError' ? undefined : { cause });
  }
  if (signal?.aborted) throw readAbortReason(signal);
  if (reader === 'none') {
    throw failed('host-response-invalid', 'SillyTavern response reader is unavailable', { failure: 'missing-reader' });
  }
  if (reader === 'json') return value;
  if (typeof value !== 'string') {
    throw failed('host-response-invalid', 'SillyTavern response body is invalid',
      { failure: reader === 'stream' ? 'invalid-chunk' : 'invalid-text' });
  }
  progress.downloadedAt = now();
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch (cause) {
    throw failed('host-json-invalid', 'SillyTavern response JSON is invalid', describeInvalidJson(value, cause));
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
