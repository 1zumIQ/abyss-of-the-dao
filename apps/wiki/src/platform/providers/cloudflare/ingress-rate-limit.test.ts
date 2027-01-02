import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { APPLAUSE_API_PATHS } from '@daoyuan/applause/protocol';
import { expect, it, vi } from 'vitest';

import { checkApplauseIngress } from './applause-ingress';
import { checkShareIngress } from './share-ingress';

it('closes an ingress whose limiter cannot answer and records the cause once per window', async () => {
  const records = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = { limit: () => Promise.reject(new TypeError('binding unavailable')) };
  const create = new Request('https://wiki.example.com/v53', { method: 'POST', headers: { 'x-rsc-action': 'share' } });

  const first = await checkShareIngress(create, { SHARE_CREATE_RATE_LIMITER: broken });
  const second = await checkShareIngress(create, { SHARE_CREATE_RATE_LIMITER: broken });
  const unbound = await checkShareIngress(create, {});
  const applause = await checkApplauseIngress(
    new Request(`https://wiki.example.com${APPLAUSE_API_PATHS.write}`, { method: 'POST' }),
    { APPLAUSE_WRITE_RATE_LIMITER: broken },
  );

  expect([first, second, unbound, applause].map((response) => response?.status)).toEqual([503, 503, 503, 503]);
  const written = records.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
  expect(written).toEqual([
    expect.objectContaining({ operation: 'share_create', reason: 'limiter-failed', exception: expect.anything() }),
    expect.objectContaining({ operation: 'share_create', reason: 'limiter-unbound' }),
    expect.objectContaining({ operation: 'applause_write', reason: 'limiter-failed' }),
  ]);
  // A repeat names the record that stands for it; Applause answers name none.
  expect([first, second, unbound, applause].map((response) => response?.headers.get(FAILURE_ID_HEADER))).toEqual([
    written[0]?.failureId, written[0]?.failureId, written[1]?.failureId, null,
  ]);
});
