import { describe, expect, it } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  projectWorkshopCloudflareQueueApiFailure,
  pushWorkshopCloudflareQueueMessage,
  resolveWorkshopCloudflareQueueId,
} from '@/platform/cloudflare-queue-api';

const configuration = { accountId: 'a'.repeat(32), apiToken: 'queue-api-token' };

/** A request that stays unanswered, or whose body never arrives, until its signal aborts. */
function stalling(stage: 'headers' | 'body') {
  const sent: AbortSignal[] = [];
  const fetchImplementation = (async (_input: string | URL | Request, init?: RequestInit) => {
    const signal = init!.signal!;
    sent.push(signal);
    if (stage === 'headers') {
      return new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => { reject(signal.reason); }, { once: true });
      });
    }
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener('abort', () => { controller.error(signal.reason); }, { once: true });
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return { sent, fetchImplementation };
}

describe('the Cloudflare Queue API deadline', () => {
  it.each([
    ['headers', { code: 'QUEUE_INVENTORY_REQUEST_FAILED' }, 'Cloudflare Queue API request failed'],
    ['body', { code: 'QUEUE_INVENTORY_RESPONSE_INVALID', providerStatus: 200 }, 'Cloudflare Queue inventory is invalid'],
  ] as const)(
    'fails the inventory read 30 s into a request whose %s stall, as the platform timeout did',
    async (stage, failure, message) => {
      const test = makeTestRunner();
      const { sent, fetchImplementation } = stalling(stage);
      try {
        let settled = false;
        const pending = resolveWorkshopCloudflareQueueId(configuration, 'daoyuan-workshop-preview-cleanup', fetchImplementation, test.runner)
          .finally(() => { settled = true; });
        const rejection = pending.catch((error: unknown) => error);

        const deadline = await test.nextWakeUp();
        expect(deadline).toBe(30_000);
        await test.advance(deadline - 1);
        expect(settled).toBe(false);
        await test.advance(1);

        const error = await rejection;
        expect(error).toMatchObject({ name: 'WorkshopCloudflareQueueApiError', message });
        expect(projectWorkshopCloudflareQueueApiFailure(error)).toEqual({
          kind: 'WorkshopCloudflareQueueApiError', phase: 'inventory', ...failure,
        });
        // The request is cut off with the deadline, not left running.
        expect(sent).toHaveLength(1);
        expect(sent[0]!.aborted).toBe(true);
        expect(test.pendingSleeps()).toBe(0);
      } finally {
        await test.dispose();
      }
    },
  );

  it('fails a push past its deadline with the push request failure', async () => {
    const test = makeTestRunner();
    const { sent, fetchImplementation } = stalling('headers');
    try {
      const failure = pushWorkshopCloudflareQueueMessage(configuration, 'queue-id', { kind: 'wake' }, {}, fetchImplementation, test.runner)
        .catch((error: unknown) => error);

      const deadline = await test.nextWakeUp();
      expect(deadline).toBe(30_000);
      await test.advance(deadline);

      expect(projectWorkshopCloudflareQueueApiFailure(await failure)).toEqual({
        kind: 'WorkshopCloudflareQueueApiError', code: 'QUEUE_PUSH_REQUEST_FAILED', phase: 'push',
      });
      expect(sent[0]!.aborted).toBe(true);
    } finally {
      await test.dispose();
    }
  });

  it('answers within the deadline and leaves no timer behind', async () => {
    const test = makeTestRunner();
    try {
      const queueId = await resolveWorkshopCloudflareQueueId(configuration, 'daoyuan-workshop-preview-cleanup', (async () => Response.json({
        success: true,
        result: [{ queue_id: 'cleanup-id', queue_name: 'daoyuan-workshop-preview-cleanup' }],
      })) as typeof fetch, test.runner);

      expect(queueId).toBe('cleanup-id');
      expect(test.pendingSleeps()).toBe(0);
    } finally {
      await test.dispose();
    }
  });
});
