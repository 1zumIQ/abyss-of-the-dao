import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
  WorkshopBrowserJsonResponseTooLargeError,
  assertWorkshopBrowserJsonByteLength,
  assertWorkshopBrowserJsonSize,
  encodeWorkshopBrowserJson,
  parseWorkshopBrowserJsonForRsc,
  workshopBrowserJsonResponse,
  workshopEncodedBrowserJsonResponse,
  workshopValidatedBrowserJsonResponse,
} from '.';

function textEnvelopeAtBytes(byteLength: number) {
  const fixedBytes = Buffer.byteLength(JSON.stringify({
    schemaVersion: 1,
    data: { text: '' },
  }), 'utf8');
  return {
    schemaVersion: 1,
    data: { text: 'x'.repeat(byteLength - fixedBytes) },
  };
}

const envelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({ text: z.string() }),
});

describe('Workshop browser JSON response budget', () => {
  it('allows the exact UTF-8 ceiling and rejects one byte above it', () => {
    const exact = textEnvelopeAtBytes(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);

    expect(encodeWorkshopBrowserJson(envelopeSchema, exact).byteLength)
      .toBe(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);
    expect(() => encodeWorkshopBrowserJson(envelopeSchema, {
      ...exact,
      data: { text: `${exact.data.text}x` },
    })).toThrow(expect.objectContaining({
      byteLength: MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES + 1,
      maxBytes: MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
    }));
  });

  it('budgets multibyte RSC values and sends the checked serialization verbatim', async () => {
    const value = { schemaVersion: 1, data: { text: '界'.repeat(32) } };
    expect(() => assertWorkshopBrowserJsonSize(value, 64)).toThrow();
    expect(() => parseWorkshopBrowserJsonForRsc(envelopeSchema, value, 64)).toThrow();

    const response = workshopBrowserJsonResponse(envelopeSchema, value);
    const expected = JSON.stringify(value);
    expect(await response.text()).toBe(expected);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(expected, 'utf8')));

    const encoded = encodeWorkshopBrowserJson(envelopeSchema, value);
    await expect(workshopEncodedBrowserJsonResponse(encoded).text())
      .resolves.toBe(encoded.json);
  });

  it('budgets an already validated value without parsing it again', async () => {
    const value = { schemaVersion: 1, data: { text: '界' } };
    const response = workshopValidatedBrowserJsonResponse(value, { status: 201 });
    expect(response.status).toBe(201);
    expect(await response.text()).toBe(JSON.stringify(value));
    expect(response.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(JSON.stringify(value), 'utf8')));

    const oversized = textEnvelopeAtBytes(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES + 1);
    expect(() => workshopValidatedBrowserJsonResponse(oversized))
      .toThrow(WorkshopBrowserJsonResponseTooLargeError);
  });

  it('rejects invalid budgets and values that do not serialize to JSON', () => {
    expect(() => encodeWorkshopBrowserJson(envelopeSchema, {
      schemaVersion: 1,
      data: { text: 'ok' },
    }, 0)).toThrow(TypeError);
    expect(() => encodeWorkshopBrowserJson(z.undefined(), undefined)).toThrow(TypeError);
    expect(() => assertWorkshopBrowserJsonByteLength(-1)).toThrow(TypeError);
    expect(assertWorkshopBrowserJsonByteLength(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
    )).toBe(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);
    expect(() => assertWorkshopBrowserJsonByteLength(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES + 1,
    )).toThrow(WorkshopBrowserJsonResponseTooLargeError);
  });
});
