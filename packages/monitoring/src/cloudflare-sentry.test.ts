import type { ErrorEvent, EventHint, Log, Metric } from '@sentry/core';
import { expect, it } from 'vitest';

import { cloudflareServerSentryOptions } from '@daoyuan/monitoring/cloudflare-sentry';
import { runInvocation } from '@daoyuan/monitoring/invocation';
import { SENTRY_DATA_COLLECTION } from '@daoyuan/monitoring/sentry-collection';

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

it('reports errors only, through a client of its own per invocation', () => {
  const enabled = cloudflareServerSentryOptions('https://key@sentry.example/1', { environment: 'production' });

  expect(enabled).toMatchObject({
    dataCollection: SENTRY_DATA_COLLECTION,
    attachStacktrace: false,
    sendClientReports: false,
    defaultIntegrations: false,
    tracePropagationTargets: [],
    cacheClient: false,
  });
  // Without a sample rate the SDK records no spans.
  expect(enabled).not.toHaveProperty('tracesSampleRate');
  expect(enabled).not.toHaveProperty('tracesSampler');
  expect(enabled).not.toHaveProperty('rpcTracePropagationBindings');
  expect(enabled.beforeSendLog?.({ level: 'error', message: 'private record' } as Log)).toBeNull();
  expect(enabled.beforeSendMetric?.({ name: 'private.metric', type: 'counter', value: 1 } as Metric)).toBeNull();
  expect(enabled.beforeBreadcrumb?.({ message: 'private breadcrumb' })).toBeNull();
  expect(cloudflareServerSentryOptions(null, { environment: 'production' }))
    .toMatchObject({ enabled: false, defaultIntegrations: false, cacheClient: false });
});
