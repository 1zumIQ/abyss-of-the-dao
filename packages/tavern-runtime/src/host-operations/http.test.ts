// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { postTavernJson, type TavernBodyProgress } from './http';

const encoder = new TextEncoder();
const privateBodyContent = 'host-response-body-test-sentinel';

/** A response whose body the test feeds chunk by chunk, like a download in flight. */
function streamedResponse(
  headers: Record<string, string> = {},
  signal?: AbortSignal,
  meta: Readonly<{ status?: number; redirected?: boolean }> = {},
) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let readerWaiting: (() => void) | undefined;
  // With no queue, the stream pulls only when the reader asks for a chunk it
  // does not have: the reader has taken everything pushed so far and waits.
  const body = new ReadableStream<Uint8Array>({
    start: (started) => {
      controller = started;
      signal?.addEventListener('abort', () => started.error(signal.reason), { once: true });
    },
    pull: () => {
      readerWaiting?.();
      readerWaiting = undefined;
    },
  }, { highWaterMark: 0 });
  const response = {
    ok: true,
    status: meta.status ?? 200,
    redirected: meta.redirected ?? false,
    headers: new Headers(headers),
    body,
    json: async (): Promise<unknown> => { throw new Error('a streamed body is read incrementally'); },
  };
  return {
    response,
    /** Resolves once the reader has consumed every pushed chunk and asks for more. */
    readerWaiting: () => new Promise<void>((resolve) => { readerWaiting = resolve; }),
    push: (bytes: Uint8Array | string) => controller.enqueue(typeof bytes === 'string' ? encoder.encode(bytes) : bytes),
    end: () => controller.close(),
    fail: (reason: unknown) => controller.error(reason),
  };
}

describe('Tavern loopback reads', () => {
  it.each([
    ['http://localhost:8000', '/api/characters/get', 'bytes=0-'],
    ['https://[::1]', '/api/settings/get', 'bytes=0-'],
    ['https://tavern.example', '/api/worldinfo/get', null],
    ['http://127.0.0.1:8000', '/api/worldinfo/edit', null],
  ] as const)('negotiates a full local read only where applicable on %s%s', async (origin, path, range) => {
    const source = {
      location: new URL(origin),
      fetch: async (_url: string, request: RequestInit) => Response.json(new Headers(request.headers).get('range')),
    } as unknown as Window;
    await expect(postTavernJson(source, { getRequestHeaders: () => ({}) }, path, {})).resolves.toBe(range);
  });

  it('rejects partial content even when it parses as a complete Worldbook', async () => {
    const source = {
      location: new URL('http://localhost:8000'),
      fetch: async () => Response.json({ entries: {} }, { status: 206 }),
    } as unknown as Window;
    const read = postTavernJson(source, { getRequestHeaders: () => ({}) }, '/api/worldinfo/get', { name: 'book' });
    await expect(read)
      .rejects.toMatchObject({ reason: 'host-response-invalid', providerStatus: 206 });
  });
});

describe('Tavern persistence diagnostics', () => {
  it.each([
    ['network rejection', async (): Promise<unknown> => { throw new Error('private endpoint'); }, 'host-request-failed'],
    ['HTTP rejection', async (): Promise<unknown> => ({ ok: false, status: 403 }), 'host-http-error'],
    ['invalid response', async (): Promise<unknown> => null, 'host-response-invalid'],
    ['invalid JSON', async (): Promise<unknown> => ({ ok: true, json: async (): Promise<unknown> => { throw new SyntaxError('private body'); } }), 'host-json-invalid'],
  ] as const)('distinguishes %s at the persistence boundary', async (_label, fetch, reason) => {
    const source = { fetch } as unknown as Window;
    const error = await postTavernJson(source, { getRequestHeaders: () => ({}) }, '/api/settings/get', {})
      .catch((error: unknown) => error);
    expect(error).toMatchObject({
      reason,
      request: { method: 'POST', pathname: '/api/settings/get', elapsedMs: expect.any(Number) },
    });
    if (reason === 'host-http-error') expect(error).toMatchObject({ providerStatus: 403 });
    // A parser message can quote the body, so it is never kept as the cause.
    if (reason === 'host-json-invalid') expect((error as Error).cause).toBeUndefined();
  });

  it('rejects a cancelled body read with its owner\'s reason rather than invalid JSON', async () => {
    const cancellation = new AbortController();
    const reason = new Error('wait expired');
    const source = { fetch: async (): Promise<unknown> => ({ ok: true, json: async (): Promise<unknown> => {
      cancellation.abort(reason);
      throw new DOMException('The operation was aborted.', 'AbortError');
    } }) } as unknown as Window;
    await expect(postTavernJson(
      source, { getRequestHeaders: () => ({}) }, '/api/settings/get', {}, cancellation.signal,
    )).rejects.toBe(reason);
  });

  it('rejects a cancelled request with its owner\'s reason, not a host failure', async () => {
    const cancellation = new AbortController();
    const reason = new Error('operation superseded');
    const source = { fetch: async (): Promise<unknown> => {
      cancellation.abort(reason);
      throw new DOMException('The operation was aborted.', 'AbortError');
    } } as unknown as Window;
    await expect(postTavernJson(
      source, { getRequestHeaders: () => ({}) }, '/api/settings/get', {}, cancellation.signal,
    )).rejects.toBe(reason);
  });

  describe('response body progress', () => {
    const post = (
      response: unknown,
      onResponse?: (progress: TavernBodyProgress) => void,
      signal?: AbortSignal,
    ) => postTavernJson(
      { fetch: async (): Promise<unknown> => response } as unknown as Window,
      { getRequestHeaders: () => ({}) },
      '/api/worldinfo/get',
      {},
      signal,
      onResponse,
    );

    it('shows the bytes that arrived while a download has not ended', async () => {
      const download = streamedResponse({ 'content-length': '40', 'content-encoding': 'gzip' });
      let progress: TavernBodyProgress | undefined;
      const waiting = download.readerWaiting();
      const read = post(download.response, (observed) => { progress = observed; });
      await waiting;
      // Headers have arrived and no byte has: a stall before the first chunk.
      expect(progress).toEqual({ declaredBytes: 40, encoding: 'gzip', receivedBytes: 0 });

      const consumed = download.readerWaiting();
      download.push('{"entries":');
      await consumed;
      expect(progress).toMatchObject({ receivedBytes: 11, lastChunkAt: expect.any(Number) });
      expect(progress).not.toHaveProperty('downloadedAt');

      download.push('{}}');
      download.end();
      await expect(read).resolves.toEqual({ entries: {} });
      expect(progress).toMatchObject({
        receivedBytes: 14,
        downloadedAt: expect.any(Number),
        parsedAt: expect.any(Number),
      });
      expect(progress!.parsedAt).toBeGreaterThanOrEqual(progress!.downloadedAt!);
    });

    it('decodes text that a chunk boundary splits inside a character', async () => {
      const download = streamedResponse();
      const read = post(download.response);
      const bytes = encoder.encode('{"name":"道缘"}');
      download.push(bytes.slice(0, 10));
      download.push(bytes.slice(10));
      download.end();
      await expect(read).resolves.toEqual({ name: '道缘' });
    });

    it('reports a download that completed but is not JSON as invalid JSON after its download ended', async () => {
      const download = streamedResponse();
      let progress: TavernBodyProgress | undefined;
      const read = post(download.response, (observed) => { progress = observed; });
      download.push('<html>');
      download.end();
      await expect(read).rejects.toMatchObject({ reason: 'host-json-invalid' });
      expect(progress).toMatchObject({ receivedBytes: 6, downloadedAt: expect.any(Number) });
      expect(progress).not.toHaveProperty('parsedAt');
    });

    it('reports a body that breaks mid-download as an interrupted request, with the bytes that arrived', async () => {
      const download = streamedResponse({ 'content-length': '90' });
      let progress: TavernBodyProgress | undefined;
      const read = post(download.response, (observed) => { progress = observed; });
      const consumed = download.readerWaiting();
      download.push('{"a":');
      await consumed;
      download.fail(new TypeError('network error'));
      await expect(read).rejects.toMatchObject({
        reason: 'host-request-failed',
        message: 'SillyTavern response body was interrupted',
        request: { response: { status: 200, declaredBytes: 90, receivedBytes: 5 } },
      });
      expect(progress).toMatchObject({ receivedBytes: 5 });
      expect(progress).not.toHaveProperty('downloadedAt');
    });

    it.each([
      ['an empty body', '', { 'content-type': 'application/json; charset=utf-8' }, {},
        { failure: 'empty-body', contentType: 'application/json', receivedBytes: 0, chars: 0, first: 'none', last: 'none' }],
      ['only JSON whitespace', ' \t\r\n', {}, {}, { failure: 'blank-body', chars: 4, first: 'none', last: 'none' }],
      ['an invalid property name', `{x:"${privateBodyContent}"}`, {}, {}, { failure: 'invalid-json', position: 1 }],
      ['a page reached through a redirect', `<!DOCTYPE html><title>${privateBodyContent}</title>\n`, { 'content-type': 'text/html' },
        { redirected: true }, { failure: 'markup', contentType: 'text/html', redirected: true, first: 'angle', last: 'angle' }],
      ['a body that ends inside a value', ` {"data":{"name":"${privateBodyContent}`, { 'content-type': 'application/json' }, {},
        { first: 'brace', last: 'letter' }],
      ['bytes that are not text', new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), {}, {},
        { failure: 'binary', receivedBytes: 4, first: 'binary' }],
    ] as const)('keeps only the shape of %s that is not JSON', async (_label, bytes, headers, meta, facts) => {
      const download = streamedResponse(headers, undefined, meta);
      const read = post(download.response);
      if (bytes.length > 0) download.push(bytes);
      download.end();
      const error: unknown = await read.catch((cause: unknown) => cause);
      expect(error).toMatchObject({ reason: 'host-json-invalid', request: { response: { status: 200, ...facts } } });
      expect((error as Error).cause).toBeUndefined();
      if (typeof bytes === 'string' && bytes.length > 0) expect(JSON.stringify(error)).not.toContain(privateBodyContent);
    });

    it.each([204, 205])('rejects a bodyless HTTP %i even with a custom reader', async (status) => {
      await expect(post({ ok: true, status, headers: new Headers(), body: null, json: async () => ({}) }))
        .rejects.toMatchObject({
          reason: 'host-json-invalid',
          request: { response: { status, reader: 'none', failure: 'no-content' } },
        });
    });

    it.each<[string, () => unknown]>([
      ['instance json', () => Object.assign(new Response(null), { json: async () => ({ ok: true }) })],
      ['instance text', () => Object.assign(new Response(null), { text: async () => '{"ok":true}' })],
      ['class json', () => new class extends Response { override async json() { return { ok: true }; } }(null)],
      ['class text', () => new class extends Response { override async text() { return '{"ok":true}'; } }(null)],
      ['legacy json without a stream API', () => ({ ok: true, json: async () => ({ ok: true }), text: async () => '' })],
    ])('reads a document provided by %s', async (_kind, response) => {
      await expect(post(response())).resolves.toEqual({ ok: true });
    });

    it('consumes a readable stream without resolving either lazy document', async () => {
      let materialized = 0;
      const response = Object.defineProperties(Response.json({ ok: true }), {
        text: { get() { materialized++; return Response.prototype.text; } },
        json: { get() { materialized++; return Response.prototype.json; } },
      });
      await expect(post(response)).resolves.toEqual({ ok: true });
      expect(materialized).toBe(0);
    });

    it('does not substitute a cached document after stream access fails', async () => {
      const cause = new TypeError('Transfer failed');
      await expect(post({ ok: true, get body() { throw cause; }, json: async () => ({}) }))
        .rejects.toMatchObject({ reason: 'host-request-failed', cause });
    });

    it('keeps the parse failure when the host hides optional response metadata', async () => {
      const response = Object.defineProperties(new Response('<html>'), {
        headers: { get() { throw new Error('No headers'); } },
        redirected: { get() { throw new Error('No redirect history'); } },
      });
      await expect(post(response)).rejects.toMatchObject({
        reason: 'host-json-invalid', request: { response: { reader: 'stream', failure: 'markup' } },
      });
    });

    it('does not consult a substitute reader when the actual stream is malformed', async () => {
      const response = Object.assign(new Response('{"incomplete":'), { json: async () => ({ ok: true }) });
      await expect(post(response)).rejects.toMatchObject({
        reason: 'host-json-invalid',
        request: { response: { reader: 'stream', bodyKind: 'stream', failure: 'unexpected-end', receivedBytes: 14 } },
      });
    });

    it('rejects a genuine empty 200 response and distinguishes it from an empty stream', async () => {
      await expect(post(new Response(null))).rejects.toMatchObject({
        reason: 'host-json-invalid',
        request: { response: { status: 200, bodyKind: 'null', reader: 'text', failure: 'empty-body', chars: 0 } },
      });
      await expect(post(new Response(''))).rejects.toMatchObject({
        request: { response: { bodyKind: 'stream', reader: 'stream', failure: 'empty-body', receivedBytes: 0 } },
      });
    });

    it('recognizes a stream already used by another reader before Workshop acquired it', async () => {
      const response = Response.json({ data: privateBodyContent });
      await response.text();
      await expect(post(response)).rejects.toMatchObject({
        reason: 'host-request-failed',
        request: { response: { reader: 'stream', bodyUsed: true, locked: true, readerError: 'TypeError' } },
      });
    });

    it.each([
      ['text', 'host-response-invalid'],
      ['json', 'host-json-invalid'],
    ] as const)('keeps a %s reader rejection and its offset without retaining private parser text', async (reader, reason) => {
      const response = Object.assign(new Response(null), {
        [reader]: async () => { throw new SyntaxError(`Unexpected token ${privateBodyContent} at position 8`); },
      });
      const error = await post(response).catch((cause: unknown) => cause);
      expect(error).toMatchObject({
        reason,
        request: { response: { failure: 'reader-rejected', reader, readerError: 'SyntaxError', position: 8 } },
      });
      expect((error as Error).cause).toBeUndefined();
      expect(JSON.stringify(error)).not.toContain(privateBodyContent);
    });

    it.each([
      [{ ok: true, body: null }, 'missing-reader'],
      [{ ok: true, text: async () => ({}) }, 'invalid-text'],
      [{ ok: true, body: new ReadableStream({ start(controller) { controller.enqueue('text'); } }) }, 'invalid-chunk'],
    ] as const)('rejects invalid readers: %s', async (response, failure) => {
      await expect(post(response)).rejects.toMatchObject({
        reason: 'host-response-invalid', request: { response: { failure } },
      });
    });

    it('accepts a body that starts with a byte order mark, as response.json() does', async () => {
      const download = streamedResponse();
      const read = post(download.response);
      download.push(new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode('{"a":1}')]));
      download.end();
      await expect(read).resolves.toEqual({ a: 1 });
    });

    it('reports a json() body that fails to download as an interrupted request', async () => {
      await expect(post({ ok: true, status: 200, json: async () => { throw new TypeError('network error'); } }))
        .rejects.toMatchObject({ reason: 'host-request-failed', message: 'SillyTavern response body was interrupted' });
    });

    it('rejects a cancelled download with its owner\'s reason', async () => {
      const cancellation = new AbortController();
      const download = streamedResponse({}, cancellation.signal);
      const read = post(download.response, undefined, cancellation.signal);
      const consumed = download.readerWaiting();
      download.push('{"a":');
      await consumed;
      const reason = new Error('wait expired');
      cancellation.abort(reason);
      await expect(read).rejects.toBe(reason);
    });

    it('keeps reading a response without a body stream through json()', async () => {
      let progress: TavernBodyProgress | undefined;
      await expect(post(
        { ok: true, headers: new Headers({ 'content-length': '2' }), json: async (): Promise<unknown> => ({}) },
        (observed) => { progress = observed; },
      )).resolves.toEqual({});
      // The body cannot be split, so nothing claims bytes were counted.
      expect(progress).toEqual({ declaredBytes: 2 });
    });

    it.each([
      ['an invalid length', { 'content-length': '12 bytes' }, {}],
      ['an unrecognised encoding', { 'content-encoding': 'x'.repeat(40) }, { encoding: 'other' }],
      ['a combined encoding', { 'content-encoding': 'Deflate, GZIP' }, { encoding: 'deflate, gzip' }],
      ['a server response time', { 'x-response-time': '1352.678ms' }, { serverMs: 1353 }],
      ['an unrecognised server response time', { 'x-response-time': 'a while' }, {}],
    ] as const)('keeps only plain framing values from %s', async (_label, headers, expected) => {
      let progress: TavernBodyProgress | undefined;
      await post(
        { ok: true, headers: new Headers(headers), json: async (): Promise<unknown> => ({}) },
        (observed) => { progress = observed; },
      );
      expect(progress).toEqual(expected);
    });
  });
});
