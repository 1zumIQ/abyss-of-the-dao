import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  decodeEmbedCookieProbeRequest,
  embedCookieProbeResponseCodec,
  encodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
} from './embed-cookie-probe';

const CHALLENGE = 'a'.repeat(43);

describe('embed Cookie capability probe contract', () => {
  it('round-trips only the current request and response Envelopes', () => {
    expect(decodeEmbedCookieProbeRequest(encodeEmbedCookieProbeRequest({
      operation: 'issue',
    }))).toEqual({ operation: 'issue' });
    expect(decodeEmbedCookieProbeRequest(encodeEmbedCookieProbeRequest({
      operation: 'confirm',
      challenge: CHALLENGE,
    }))).toEqual({ operation: 'confirm', challenge: CHALLENGE });
    expect(embedCookieProbeResponseCodec.decode(encodeEmbedCookieProbeResponse({
      operation: 'issued',
      challenge: CHALLENGE,
    })).data).toEqual({ operation: 'issued', challenge: CHALLENGE });
    expect(embedCookieProbeResponseCodec.decode(encodeEmbedCookieProbeResponse({
      operation: 'confirmed',
      cookieRoundTrip: 'unavailable',
    })).data).toEqual({
      operation: 'confirmed',
      cookieRoundTrip: 'unavailable',
    });
  });

  it.each([
    { operation: 'issue' },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION + 1,
      data: { operation: 'issue' },
    },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
      data: { operation: 'confirm', challenge: 'short' },
    },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
      data: { operation: 'issue', identity: 'forbidden' },
    },
  ])('rejects flat, future, malformed, and identity-bearing requests', (value) => {
    expect(decodeEmbedCookieProbeRequest(value)).toBeNull();
  });

  it.each([
    { operation: 'confirmed', cookieRoundTrip: 'available' },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION + 1,
      data: { operation: 'confirmed', cookieRoundTrip: 'available' },
    },
    {
      schemaVersion: EMBED_COOKIE_PROBE_SCHEMA_VERSION,
      data: { operation: 'confirmed', cookieRoundTrip: 'unknown' },
    },
  ])('rejects flat, future, and indeterminate responses', (value) => {
    expect(embedCookieProbeResponseCodec.safeDecode(value).success).toBe(false);
  });

  it('pins the shipped v1 probe request and response bytes', () => {
    // The probe protocol has shipped only schemaVersion 1; freezing both
    // operation arms keeps additive operations from rejecting served bytes.
    expect(decodeFrozenBytes(
      { decode: decodeEmbedCookieProbeRequest },
      '{"schemaVersion":1,"data":{"operation":"issue"}}',
    )).toEqual({ operation: 'issue' });
    expect(decodeFrozenBytes(
      { decode: decodeEmbedCookieProbeRequest },
      '{"schemaVersion":1,"data":{"operation":"confirm","challenge":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}',
    )).toEqual({ operation: 'confirm', challenge: CHALLENGE });
    expect(decodeFrozenBytes(
      { decode: (value: unknown) => embedCookieProbeResponseCodec.decode(value).data },
      '{"schemaVersion":1,"data":{"operation":"issued","challenge":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}',
    )).toEqual({ operation: 'issued', challenge: CHALLENGE });
    expect(decodeFrozenBytes(
      { decode: (value: unknown) => embedCookieProbeResponseCodec.decode(value).data },
      '{"schemaVersion":1,"data":{"operation":"confirmed","cookieRoundTrip":"available"}}',
    )).toEqual({ operation: 'confirmed', cookieRoundTrip: 'available' });
  });
});

