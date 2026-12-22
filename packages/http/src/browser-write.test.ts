import { describe, expect, it } from 'vitest';

import { evaluateBrowserWriteOrigin } from '@daoyuan/http/browser-write';

const WRITE_URL = 'https://example.test/api/write';
const allowed = () => new Set(['https://example.test']);

function writeRequest(headers: HeadersInit = {}): Request {
  return new Request(WRITE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: '{}',
  });
}

describe('evaluateBrowserWriteOrigin', () => {
  it('rejects missing Origin before endpoint work can run', () => {
    expect(evaluateBrowserWriteOrigin(writeRequest(), allowed)).toEqual({
      ok: false,
      reason: 'missing-origin',
    });
  });

  it('rejects foreign Origin and opaque null', () => {
    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'https://evil.example',
    }), allowed)).toEqual({ ok: false, reason: 'origin-not-allowed' });

    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'null',
    }), allowed)).toEqual({ ok: false, reason: 'invalid-origin' });
  });

  it('rejects non same-origin Sec-Fetch-Site while ignoring Referer', () => {
    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'cross-site',
      Referer: 'https://example.test/embed/v52/characters/x',
    }), allowed)).toEqual({ ok: false, reason: 'sec-fetch-site' });

    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-site',
    }), allowed)).toEqual({ ok: false, reason: 'sec-fetch-site' });

    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': '',
    }), allowed)).toEqual({ ok: false, reason: 'sec-fetch-site' });

    expect(evaluateBrowserWriteOrigin(writeRequest({
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
    }), allowed).ok).toBe(true);
    expect(evaluateBrowserWriteOrigin(writeRequest({ Origin: 'https://example.test' }), allowed).ok).toBe(true);
  });

  it('reads the trusted origins only for a well-formed Origin', () => {
    let reads = 0;
    const counted = () => { reads++; return allowed(); };
    expect(evaluateBrowserWriteOrigin(writeRequest({ Origin: 'null' }), counted).ok).toBe(false);
    expect(reads).toBe(0);
    expect(evaluateBrowserWriteOrigin(writeRequest({ Origin: 'https://example.test' }), counted).ok).toBe(true);
    expect(reads).toBe(1);
  });
});
