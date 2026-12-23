import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

/**
 * Bounded request body reading: declared and streamed sizes, identity
 * encoding and strict UTF-8 JSON. Each endpoint chooses its own byte limit.
 */
export type BoundedRequestBody = Uint8Array<ArrayBuffer> | null | 'too-large';

export function contentLengthExceedsLimit(value: string | null, maxBytes: number): boolean {
  const digits = value?.trim() ?? '';
  return /^\d+$/u.test(digits) && BigInt(digits) > BigInt(maxBytes);
}

export function hasIdentityContentEncoding(value: string | null): boolean {
  return value == null || value.trim().toLowerCase() === 'identity';
}

/**
 * Reads at most `maxBytes` of the body. A larger body is cancelled and reads
 * as `'too-large'`; an empty one reads as `null`. The reader's lock is
 * released however the read ends, including when it is interrupted.
 */
export const boundedRequestBody = Effect.fn('http.read-body')((
  { body }: Readonly<{ body: ReadableStream<Uint8Array> | null }>,
  maxBytes: number,
): Effect.Effect<BoundedRequestBody, unknown> => {
  if (!body) return Effect.succeed(null);
  // A body that is already locked or read fails the read, as its rejected Promise did.
  return Effect.try({ try: () => body.getReader(), catch: (cause) => cause }).pipe(
    Effect.flatMap((reader) => readChunks(reader, maxBytes).pipe(
      Effect.ensuring(Effect.sync(() => { reader.releaseLock(); })),
    )),
    Effect.map((read) => (read === 'too-large' ? read : joinChunks(read))),
  );
});

function readChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Effect.Effect<readonly Uint8Array[] | 'too-large', unknown> {
  return Effect.gen(function* () {
    const chunks: Uint8Array[] = [];
    let byteLength = 0;
    while (true) {
      const { done, value } = yield* portStep(() => reader.read());
      if (done) return chunks;
      if (!value) continue;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        // The body is already rejected as too large; a sender that fails to stop changes nothing.
        yield* portStep(() => reader.cancel()).pipe(Effect.ignore);
        return 'too-large';
      }
      chunks.push(value);
    }
  });
}

function joinChunks(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> | null {
  const byteLength = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  if (byteLength === 0) return null;
  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * A request body that ended before it was read: the sender closed the
 * connection, which is neither a malformed request nor a server failure, or
 * this server could not read the stream, which is a server failure.
 */
export class RequestBodyReadFailed extends Data.TaggedError('RequestBodyReadFailed')<{
  readonly reason: 'client-disconnected' | 'read-failed';
  readonly cause: unknown;
}> {}

/** What workerd rejects an inbound body read with when the client's connection closed; the request's signal stays unaborted. */
const CONNECTION_LOST = 'Network connection lost.';

function isClientDisconnect(request: Request, cause: unknown): boolean {
  return request.signal.aborted
    || (cause instanceof Error && (cause.name === 'AbortError' || cause.message === CONNECTION_LOST));
}

/** `boundedRequestBody` of an inbound request, whose failed read says which side ended it. */
export function requestBodyBytes(
  request: Request,
  maxBytes: number,
): Effect.Effect<BoundedRequestBody, RequestBodyReadFailed> {
  return boundedRequestBody(request, maxBytes).pipe(Effect.mapError((cause) => new RequestBodyReadFailed({
    reason: isClientDisconnect(request, cause) ? 'client-disconnected' : 'read-failed', cause,
  })));
}

/** `boundedRequestBody` for callers that still await a Promise. */
export const readBoundedRequestBody = promiseFunction(boundedRequestBody);

const UTF8_JSON_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

export function parseUtf8Json(body: Uint8Array): unknown {
  return JSON.parse(UTF8_JSON_DECODER.decode(body)) as unknown;
}

const UTF8_CONTENT_TYPE = /^([^\s;]+)(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu;

/** Whether a `Content-Type` names one of `mediaTypes`, with no parameter but one UTF-8 charset. */
export function hasUtf8ContentType(value: string | null, mediaTypes: readonly string[]): boolean {
  const mediaType = UTF8_CONTENT_TYPE.exec(value ?? '')?.[1];
  return mediaType !== undefined && mediaTypes.includes(mediaType.toLowerCase());
}

/** Whether the request carries no body, streamed or declared. */
export function hasNoRequestBody(request: Request): boolean {
  if (request.body !== null || request.headers.has('transfer-encoding')) return false;
  const contentLength = request.headers.get('content-length');
  return contentLength === null || /^\s*0\s*$/u.test(contentLength);
}

export function hasNoQueryParameters(request: Request): boolean {
  return new URL(request.url).searchParams.size === 0;
}

/**
 * Reads a bounded, identity-encoded `application/json` UTF-8 body. Succeeds
 * with `undefined`, which no JSON document produces, when the request fails a
 * precondition or is not JSON; a body that could not be read is a failure.
 */
export function jsonRequestBody(request: Request, maxBytes: number): Effect.Effect<unknown, RequestBodyReadFailed> {
  return Effect.suspend(() => {
    if (
      contentLengthExceedsLimit(request.headers.get('content-length'), maxBytes)
      || !hasIdentityContentEncoding(request.headers.get('content-encoding'))
      || !hasUtf8ContentType(request.headers.get('content-type'), ['application/json'])
    ) return Effect.succeed(undefined);
    return Effect.map(requestBodyBytes(request, maxBytes), (body) => {
      if (body === null || body === 'too-large') return undefined;
      try {
        return parseUtf8Json(body);
      } catch {
        // Bytes that are not UTF-8 JSON are the sender's malformed request.
        return undefined;
      }
    });
  });
}
