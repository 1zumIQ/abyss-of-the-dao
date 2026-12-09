import { afterEach, expect, it, vi } from 'vitest';
import { Think } from '@cloudflare/think';

import { WorkshopScriptReviewAgent } from '@/app/cloudflare-worker';

// A fresh isolate: this file runs nothing but an Agent's alarm, so no fetch
// handler installed the Workshop reporter before it.

afterEach(() => vi.restoreAllMocks());

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';

it('reports an alarm that throws in an isolate that only ran the alarm, under a failure ID', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const failure = new TypeError('queued review turn failed');
  // The Agents SDK's alarm runs the Agent's queued jobs; this one fails.
  Object.defineProperty(Think.prototype, 'alarm', {
    value: async () => { throw failure; },
    configurable: true,
    writable: true,
  });
  const agent = new WorkshopScriptReviewAgent(
    { id: { name: attemptId }, waitUntil: () => undefined } as never,
    {} as never,
  ) as unknown as { alarm(): Promise<void> };

  await expect(agent.alarm()).rejects.toBe(failure);

  const records = errors.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
  expect(records).toEqual([expect.objectContaining({
    event: 'workshop.failure',
    operation: 'script_review_agent_alarm',
    subsystem: 'script_review',
    workItemId: attemptId,
    failureId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u),
  })]);
  expect(records[0]).not.toHaveProperty('reporter');
  Reflect.deleteProperty(Think.prototype, 'alarm');
});
