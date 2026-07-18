import { describe, expect, it } from '@jest/globals';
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
  it('parses a strict UTF-8 JSON body without consuming the original request', async () => {
    const request = jsonRequest(JSON.stringify({ value: 'valid' }));

    await expect(parseWorkshopJson(request, bodySchema)).resolves.toEqual({
      ok: true,
      value: { value: 'valid' },
    });
    expect(request.bodyUsed).toBe(false);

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

  it('rejects every query parameter, including an empty-valued key', () => {
    expect(hasNoQueryParameters(
      new Request('https://daoyuan.example/workshop/api/example'),
    )).toBe(true);
    expect(hasNoQueryParameters(
      new Request('https://daoyuan.example/workshop/api/example?unexpected='),
    )).toBe(false);
  });
});
