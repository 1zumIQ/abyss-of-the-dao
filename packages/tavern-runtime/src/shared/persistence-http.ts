import { WorkshopTavernHostError } from './diagnostics';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function persistenceFailure(
  reason: ConstructorParameters<typeof WorkshopTavernHostError>[0],
  message: string,
  pathname: string,
  startedAt: number,
  options?: ErrorOptions,
  providerStatus?: number,
): WorkshopTavernHostError {
  return Object.assign(new WorkshopTavernHostError(reason, message, options, providerStatus), {
    request: { method: 'POST', pathname, elapsedMs: Math.round(performance.now() - startedAt) },
  });
}

/**
 * What one response body has done so far, for timeout diagnostics. Times are
 * `performance.now()` readings and sizes are counts: it carries framing facts,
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
export type TavernResponseObserver = (progress: TavernBodyProgress) => void;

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
    return {};
  }
}

/**
 * Reads the body chunk by chunk, so a stalled download shows how many bytes
 * arrived, then parses it. A response without a body stream keeps the single
 * `json()` call, which cannot separate the two.
 */
async function readBodyJson(
  response: Record<string, unknown>,
  progress: TavernBodyProgress,
): Promise<unknown> {
  const stream = response.body;
  const getReader = isRecord(stream) ? stream.getReader : undefined;
  if (typeof getReader !== 'function') {
    return (response.json as () => Promise<unknown>).call(response);
  }
  const reader = getReader.call(stream) as {
    read(): Promise<{ done: boolean; value?: unknown }>;
  };
  const decoder = new TextDecoder();
  const parts: string[] = [];
  progress.receivedBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!ArrayBuffer.isView(value)) throw new TypeError('SillyTavern response body chunk is not binary');
    progress.receivedBytes += value.byteLength;
    progress.lastChunkAt = performance.now();
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  progress.downloadedAt = performance.now();
  const parsed = JSON.parse(parts.join('')) as unknown;
  progress.parsedAt = performance.now();
  return parsed;
}

export async function postTavernJson(
  sourceWindow: Window,
  context: Record<string, unknown>,
  pathname: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  onResponse?: TavernResponseObserver,
): Promise<unknown> {
  const startedAt = performance.now();
  const response = await postTavern(
    sourceWindow,
    context,
    pathname,
    body,
    signal,
  );
  const progress = readFramingHeaders(response);
  // Separates waiting for SillyTavern from reading and parsing its body.
  onResponse?.(progress);
  if (typeof response.json !== 'function') {
    throw persistenceFailure('host-response-invalid', 'SillyTavern persistence was not confirmed', pathname, startedAt);
  }
  try {
    return await readBodyJson(response, progress);
  } catch (cause) {
    // Cancelling a read also interrupts its body; that is not a malformed response.
    if (signal?.aborted === true) {
      throw persistenceFailure('host-request-failed', 'SillyTavern request was cancelled', pathname, startedAt, { cause });
    }
    throw persistenceFailure('host-json-invalid', 'SillyTavern response JSON is invalid', pathname, startedAt, { cause });
  }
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
    throw persistenceFailure(
      'host-request-failed',
      signal?.aborted === true ? 'SillyTavern request was cancelled' : 'SillyTavern request failed',
      pathname, startedAt, { cause },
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
