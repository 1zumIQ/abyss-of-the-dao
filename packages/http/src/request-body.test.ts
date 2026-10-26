import { describe, expect, it } from 'vitest';

import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  readBoundedRequestBody,
  readJsonRequestBody,
} from '@daoyuan/http/request-body';

function jsonRequest(body: string, headers: HeadersInit = {}): Request {
  return new Request('https://example.test/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  });
}

describe('bounded request bodies', () => {
  it('compares only well-formed declared lengths', () => {
    expect(contentLengthExceedsLimit('11', 10)).toBe(true);
    expect(contentLengthExceedsLimit(' 10 ', 10)).toBe(false);
    expect(contentLengthExceedsLimit('99999999999999999999999', 10)).toBe(true);
    expect(contentLengthExceedsLimit('-1', 10)).toBe(false);
    expect(contentLengthExceedsLimit(null, 10)).toBe(false);
  });

  it('accepts only an absent or identity content encoding', () => {
    expect(hasIdentityContentEncoding(null)).toBe(true);
    expect(hasIdentityContentEncoding(' Identity ')).toBe(true);
    expect(hasIdentityContentEncoding('gzip')).toBe(false);
  });

  it('stops reading a streamed body past its limit', async () => {
    expect(await readBoundedRequestBody(jsonRequest('12345'), 4)).toBe('too-large');
    expect(await readBoundedRequestBody(jsonRequest('1234'), 4)).toEqual(new TextEncoder().encode('1234'));
    expect(await readBoundedRequestBody(new Request('https://example.test/api'), 4)).toBeNull();
  });

  it('reads JSON only from bounded identity-encoded UTF-8 JSON requests', async () => {
    expect(await readJsonRequestBody(jsonRequest('{"a":1}'), 64)).toEqual({ a: 1 });
    expect(await readJsonRequestBody(jsonRequest('{"a":1}', { 'Content-Type': 'application/json; charset=utf-8' }), 64)).toEqual({ a: 1 });
    expect(await readJsonRequestBody(jsonRequest('{"a":1}', { 'Content-Type': 'text/plain' }), 64)).toBeUndefined();
    expect(await readJsonRequestBody(jsonRequest('{"a":1}', { 'Content-Encoding': 'gzip' }), 64)).toBeUndefined();
    expect(await readJsonRequestBody(jsonRequest('{"a":1}'), 3)).toBeUndefined();
    expect(await readJsonRequestBody(jsonRequest('{oops'), 64)).toBeUndefined();
  });
});
