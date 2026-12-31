import { runPromise } from '@daoyuan/effect-kit/run';
import { describe, expect, it } from 'vitest';

import { describeCloudflareRejection, readCloudflareEnvelope } from './cloudflare-api';

const read = (body: BodyInit, status = 200) => runPromise(readCloudflareEnvelope(new Response(body, { status })));

describe('readCloudflareEnvelope', () => {
  it('accepts null errors and keeps the result and its page information', async () => {
    const envelope = { success: true, errors: null, result: { id: 'a' }, result_info: { cursor: 'next' } };
    await expect(read(JSON.stringify(envelope))).resolves.toEqual(envelope);
  });

  it.each(['<html>', '', '[]', '{"success":"yes"}'])('answers null for %j, which is no envelope', async (body) => {
    await expect(read(body, 502)).resolves.toBeNull();
  });

  it('fails with the cause of a body that breaks off', async () => {
    const broken = new TypeError('terminated');
    await expect(read(new ReadableStream({ start(controller) { controller.error(broken); } }))).rejects.toBe(broken);
  });
});

describe('describeCloudflareRejection', () => {
  it('keeps the status, the error codes and the Ray ID, and tells an unreadable answer apart', () => {
    const response = new Response(null, { status: 403, headers: { 'cf-ray': '8f0c1d2e3f4a5b6c-SJC' } });
    const envelope = { success: false, errors: [{ code: 10000, message: 'Authentication error' }] };
    expect(describeCloudflareRejection(response, envelope)).toBe('HTTP 403: 10000: Authentication error (ray 8f0c1d2e3f4a5b6c-SJC)');
    expect(describeCloudflareRejection(new Response(null, { status: 502 }), null)).toBe('HTTP 502, unexpected response body');
  });
});
