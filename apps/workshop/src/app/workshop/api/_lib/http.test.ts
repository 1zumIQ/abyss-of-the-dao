import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  WORKSHOP_API_JSON_MAX_BYTES,
  hasNoQueryParameters,
  parseWorkshopJson,
} from './http';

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

    await expect(parseWorkshopJson(request, bodySchema)).resolves.toEqual({
      ok: true,
      value: { value: 'valid' },
    });
    expect(request.bodyUsed).toBe(true);

    await expect(parseWorkshopJson(
      jsonRequest(JSON.stringify({ value: 'valid', extra: true })),
      bodySchema,
    )).resolves.toEqual({ ok: false, code: 'INVALID_REQUEST', status: 400 });
  });

  it('enforces content type, identity encoding, and the shared 64 KiB limit', async () => {
    await expect(parseWorkshopJson(
      jsonRequest('{"value":"valid"}', { 'Content-Type': 'text/plain' }),
      bodySchema,
    )).resolves.toEqual({
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
    await expect(parseWorkshopJson(
      jsonRequest('{"value":"valid"}', { 'Content-Encoding': 'gzip' }),
      bodySchema,
    )).resolves.toEqual({
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      status: 415,
    });
    await expect(parseWorkshopJson(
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

    await expect(parseWorkshopJson(request, bodySchema)).resolves.toEqual({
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

    await expect(parseWorkshopJson(
      jsonRequest(exactBody),
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({ ok: true, value: { value: 'x'.repeat(20) } });

    const contentLengthRejected = jsonRequest(exactBody, {
      'Content-Length': String(maxBytes + 1),
    });
    await expect(parseWorkshopJson(
      contentLengthRejected,
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });
    expect(contentLengthRejected.bodyUsed).toBe(false);

    await expect(parseWorkshopJson(
      jsonRequest(`${exactBody} `),
      bodySchema,
      { maxBytes },
    )).resolves.toEqual({
      ok: false,
      code: 'PAYLOAD_TOO_LARGE',
      status: 413,
    });

    await expect(parseWorkshopJson(
      jsonRequest(JSON.stringify({ value: 'valid' })),
      bodySchema,
    )).resolves.toEqual({ ok: true, value: { value: 'valid' } });
  });

  it('reads a small payload without allocating its full route-specific budget', async () => {
    await expect(parseWorkshopJson(
      jsonRequest(JSON.stringify({ value: 'valid' })),
      bodySchema,
      { maxBytes: Number.MAX_SAFE_INTEGER },
    )).resolves.toEqual({ ok: true, value: { value: 'valid' } });
  });

  it('rejects invalid route-specific byte limits before reading the body', async () => {
    const request = jsonRequest(JSON.stringify({ value: 'valid' }));

    await expect(parseWorkshopJson(request, bodySchema, { maxBytes: 0 }))
      .rejects.toThrow(TypeError);
    expect(request.bodyUsed).toBe(false);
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
