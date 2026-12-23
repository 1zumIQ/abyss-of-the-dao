import { describe, expect, it } from 'vitest';

import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  hasNoQueryParameters,
  hasNoRequestBody,
  hasUtf8ContentType,
  jsonRequestBody,
  readBoundedRequestBody,
} from '@daoyuan/http/request-body';
import { runPromise } from '@daoyuan/effect-kit/run';

const readJson = (request: Request, maxBytes: number) => runPromise(jsonRequestBody(request, maxBytes));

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
    expect(await readJson(jsonRequest('{"a":1}'), 64)).toEqual({ a: 1 });
    expect(await readJson(jsonRequest('{"a":1}', { 'Content-Type': 'application/json; charset=utf-8' }), 64)).toEqual({ a: 1 });
    expect(await readJson(jsonRequest('{"a":1}', { 'Content-Type': 'text/plain' }), 64)).toBeUndefined();
    expect(await readJson(jsonRequest('{"a":1}', { 'Content-Encoding': 'gzip' }), 64)).toBeUndefined();
    expect(await readJson(jsonRequest('{"a":1}'), 3)).toBeUndefined();
    expect(await readJson(jsonRequest('{oops'), 64)).toBeUndefined();
  });

  it.each([
    ['the client closed the connection', Object.assign(new Error('Network connection lost.'), { retryable: true }), 'client-disconnected'],
    ['the request was aborted', new DOMException('This operation was aborted', 'AbortError'), 'client-disconnected'],
    ['the stream broke on this server', new TypeError('stream is broken'), 'read-failed'],
  ])('fails a read when %s, never as malformed JSON', async (_label, cause, reason) => {
    const request = new Request('https://example.test/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: new ReadableStream({ start(controller) { controller.error(cause); } }),
      duplex: 'half',
    } as RequestInit);

    await expect(readJson(request, 64)).rejects.toMatchObject({ _tag: 'RequestBodyReadFailed', reason, cause });
  });
});

describe('request shape', () => {
  it.each([
    ['application/json', true],
    ['Application/JSON; charset=UTF-8', true],
    ['application/json ;charset="utf-8"', true],
    ['application/x-www-form-urlencoded', true],
    ['application/json; charset=latin1', false],
    ['application/json; version=1', false],
    ['application/json;', false],
    ['application/jsonx', false],
    ['text/json', false],
    ['', false],
    [null, false],
  ])('judges the content type %j', (value, accepted) => {
    expect(hasUtf8ContentType(value, ['application/json', 'application/x-www-form-urlencoded'])).toBe(accepted);
  });

  it('accepts only the media types its caller names', () => {
    expect(hasUtf8ContentType('application/x-www-form-urlencoded', ['application/json'])).toBe(false);
  });

  it('sees a streamed or declared body', () => {
    const url = 'https://example.test/api';
    expect(hasNoRequestBody(new Request(url))).toBe(true);
    expect(hasNoRequestBody(new Request(url, { method: 'DELETE', headers: { 'Content-Length': '0' } }))).toBe(true);
    expect(hasNoRequestBody(new Request(url, { method: 'DELETE', headers: { 'Content-Length': '2' } }))).toBe(false);
    expect(hasNoRequestBody(jsonRequest('{}'))).toBe(false);
  });

  it('sees every query parameter, including one without a value', () => {
    expect(hasNoQueryParameters(new Request('https://example.test/api'))).toBe(true);
    expect(hasNoQueryParameters(new Request('https://example.test/api?unexpected='))).toBe(false);
  });
});
