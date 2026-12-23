import { runPromise } from '@daoyuan/effect-kit/run';
import { describe, expect, it } from 'vitest';

import { readCloudflareEnvelope } from './cloudflare-api';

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
