import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { runPromise } from '@daoyuan/effect-kit/run';

import {
  WORKSHOP_API_JSON_MAX_BYTES,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
  type WorkshopJsonParseOptions,
} from './http';

/** The parser as the routes run it, one Promise per request. */
function parseJson<Value>(request: Request, schema: z.ZodType<Value>, options?: WorkshopJsonParseOptions) {
  return runPromise(parseWorkshopJson(request, schema, options));
}

const bodySchema = z.strictObject({ value: z.string() });

function jsonRequest(body: string, headers: HeadersInit = {}): Request {
  return new Request('https://daoyuan.example/workshop/api/example', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
    body,
  });
}

describe('Workshop shared HTTP request parsing', () => {
  it('parses a strict UTF-8 JSON body by consuming the original request', async () => {
    const request = jsonRequest(JSON.stringify({ value: 'valid' }));

    await expect(parseJson(request, bodySchema)).resolves.toEqual({
      ok: true,
      value: { value: 'valid' },
    });
    expect(request.bodyUsed).toBe(true);

    await expect(parseJson(
      jsonRequest(JSON.stringify({ value: 'valid', extra: true })),
      bodySchema,
    )).resolves.toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
  });

  it('enforces content type, identity encoding, and the shared 64 KiB limit', async () => {
    await expect(parseJson(
      jsonRequest('{"value":"valid"}', { 'Content-Type': 'text/plain' }),
      bodySchema,
    )).resolves.toEqual({
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
    await expect(parseJson(
      jsonRequest('{"value":"valid"}', { 'Content-Encoding': 'gzip' }),
      bodySchema,
    )).resolves.toEqual({
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
    await expect(parseJson(
      jsonRequest(JSON.stringify({ value: 'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES) })),
      bodySchema,
    )).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });
  });

  it('cancels an unbounded stream as soon as the limit is crossed', async () => {
    const chunkByteLength = 1_024;
    let pullCount = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pullCount += 1;
        controller.enqueue(new Uint8Array(chunkByteLength));
      },
      cancel() {
        cancelled = true;
      },
    }, { highWaterMark: 0 });
    const request = new Request('https://daoyuan.example/workshop/api/example', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
      duplex: 'half',
    } as RequestInit & Readonly<{ duplex: 'half' }>);

    await expect(parseJson(request, bodySchema)).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });
    expect(request.bodyUsed).toBe(true);
    expect(cancelled).toBe(true);
    expect(pullCount).toBe((WORKSHOP_API_JSON_MAX_BYTES / chunkByteLength) + 1);
  });

  it('supports a route-specific byte limit without changing the default limit', async () => {
    const maxBytes = 32;
    const exactBody = JSON.stringify({ value: 'x'.repeat(20) });
    expect(new TextEncoder().encode(exactBody)).toHaveLength(maxBytes);

    await expect(parseJson(
      jsonRequest(exactBody),
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({ ok: true, value: { value: 'x'.repeat(20) } });

    const contentLengthRejected = jsonRequest(exactBody, {
      'Content-Length': String(maxBytes + 1),
    });
    await expect(parseJson(
      contentLengthRejected,
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });
    expect(contentLengthRejected.bodyUsed).toBe(false);

    await expect(parseJson(
      jsonRequest(`${exactBody} `),
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });

    await expect(parseJson(
      jsonRequest(JSON.stringify({ value: 'valid' })),
      bodySchema,
    )).resolves.toEqual({ ok: true, value: { value: 'valid' } });
  });

  it('reads a small payload without allocating its full route-specific budget', async () => {
    await expect(parseJson(
      jsonRequest(JSON.stringify({ value: 'valid' })),
      bodySchema,
      { maxBytes: Number.MAX_SAFE_INTEGER },
    )).resolves.toEqual({ ok: true, value: { value: 'valid' } });
  });

  it('rejects invalid route-specific byte limits before reading the body', async () => {
    const request = jsonRequest(JSON.stringify({ value: 'valid' }));

    await expect(parseJson(request, bodySchema, { maxBytes: 0 }))
      .rejects.toThrow(TypeError);
    expect(request.bodyUsed).toBe(false);
  });

  it('answers malformed JSON as invalid input but leaves a body the runtime fails to read as a failure', async () => {
    const lost = new TypeError('Network connection lost.');
    const failing = new Request('https://daoyuan.example/workshop/api/example', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: new ReadableStream<Uint8Array>({ pull(controller) { controller.error(lost); } }),
      duplex: 'half',
    } as RequestInit & Readonly<{ duplex: 'half' }>);

    await expect(parseJson(jsonRequest('{"value":'), bodySchema))
      .resolves.toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
    await expect(parseJson(failing, bodySchema)).rejects.toBe(lost);
  });

  it('leaves a schema that throws while validating as a defect, not invalid input', async () => {
    const broken = new RangeError('refinement broke');
    const throwing = z.object({ value: z.string() }).superRefine(() => { throw broken; });

    await expect(parseJson(jsonRequest(JSON.stringify({ value: 'valid' })), throwing)).rejects.toBe(broken);
  });

  it('reads invalid route parameters as null but keeps the framework\'s failure to provide them', async () => {
    const schema = z.strictObject({ packageId: z.string().regex(/^[a-z]+$/u) });
    const unavailable = new TypeError('params unavailable');

    await expect(runPromise(readWorkshopRouteParameters(Promise.resolve({ packageId: 'Not Valid' }), schema))).resolves.toBeNull();
    await expect(runPromise(readWorkshopRouteParameters(Promise.resolve({ packageId: 'valid' }), schema)))
      .resolves.toEqual({ packageId: 'valid' });
    await expect(runPromise(readWorkshopRouteParameters(Promise.reject(unavailable), schema))).rejects.toBe(unavailable);
  });

  it('rejects every query parameter, including an empty-valued key', () => {
    expect(hasNoQueryParameters(
      new Request('https://daoyuan.example/workshop/api/example'),
    )).toBe(true);
    expect(hasNoQueryParameters(
      new Request('https://daoyuan.example/workshop/api/example?unexpected='),
    )).toBe(false);
  });
});
