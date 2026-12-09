import type { ErrorEvent, EventHint } from '@sentry/core';
import { expect, it } from 'vitest';

import { cloudflareServerSentryOptions } from '@daoyuan/monitoring/cloudflare-sentry';
import { runInvocation } from '@daoyuan/monitoring/invocation';

it('tags a Worker event with its isolate and the invocation it belongs to', async () => {
  const { beforeSend } = cloudflareServerSentryOptions('https://key@sentry.example/1', { environment: 'production' });

  const event = await runInvocation(
    { trigger: 'workflow_step', operation: 'prepare registry publication', executionId: 'publication-1' },
    async () => beforeSend!({ type: undefined, tags: { 'daoyuan.operation': 'publish' } } as ErrorEvent, {} as EventHint),
  );

  expect(event).toMatchObject({
    tags: {
      'daoyuan.operation': 'publish',
      'daoyuan.isolate_id': expect.stringMatching(/^[0-9a-f]{16}$/u),
    },
    contexts: {
      invocation: { trigger: 'workflow_step', operation: 'prepare registry publication', executionId: 'publication-1' },
    },
  });
});
