import { describe, expect, it } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import {
  parseExternalAuthAttemptCreateRequest,
  parseExternalAuthAttemptResultRequest,
} from './external-request';

function jsonRequest(body: unknown, headers?: Record<string, string>): Request {
  return new Request('https://daoyuan.example/api/auth/embed/external/attempt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('external embed Auth request parsing', () => {
  it('accepts only current bounded JSON envelopes', async () => {
    await expect(parseExternalAuthAttemptCreateRequest(jsonRequest(
      encodeExternalAuthAttemptCreateRequest({
        returnTo: '/embed/applause',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
    ))).resolves.toEqual({
      returnTo: '/embed/applause',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    await expect(parseExternalAuthAttemptResultRequest(jsonRequest(
      encodeExternalAuthAttemptResultRequest({
        attemptId: 'a'.repeat(32),
        pollSecret: 's'.repeat(43),
      }),
    ))).resolves.toEqual({
      attemptId: 'a'.repeat(32),
      pollSecret: 's'.repeat(43),
    });
  });

  it('rejects bare, compressed, oversized, malformed, and future payloads', async () => {
    await expect(parseExternalAuthAttemptCreateRequest(jsonRequest({
      returnTo: '/embed/applause',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }))).resolves.toBeNull();
    await expect(parseExternalAuthAttemptCreateRequest(jsonRequest(
      encodeExternalAuthAttemptCreateRequest({
        returnTo: '/embed/applause',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
      { 'Content-Encoding': 'gzip' },
    ))).resolves.toBeNull();
    await expect(parseExternalAuthAttemptCreateRequest(jsonRequest(
      encodeExternalAuthAttemptCreateRequest({
        returnTo: '/embed/applause',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
      { 'Content-Length': '5000' },
    ))).resolves.toBeNull();
    await expect(parseExternalAuthAttemptCreateRequest(new Request(
      'https://daoyuan.example/api/auth/embed/external/attempt',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{',
      },
    ))).resolves.toBeNull();
    await expect(parseExternalAuthAttemptCreateRequest(jsonRequest({
      schemaVersion: 99,
      data: {
        returnTo: '/embed/applause',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      },
    }))).resolves.toBeNull();
  });
});
