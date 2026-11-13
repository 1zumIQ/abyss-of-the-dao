import { NonRetryableError } from 'cloudflare:workflows';
import { expect, it, vi } from 'vitest';

import { AGENT_MODEL_REQUEST_RETRY } from '@daoyuan/agent-runtime/model-retry';

import { createWorkshopScriptReviewClassifier } from './script-review-classifier';

const call = {
  model: 'openai/decisions',
  request: { input: [{ role: 'user', content: [] }], questions: [] },
  metadata: { attemptId: 'attempt', entryId: 'entry', questionSetId: 'script-review-risk-v1' },
  timeoutMs: 60_000,
  retries: AGENT_MODEL_REQUEST_RETRY,
} as unknown as Parameters<ReturnType<typeof createWorkshopScriptReviewClassifier>['decide']>[0];

it('asks the environment gateway to retry the request as the call says', async () => {
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers: [] }));
  const classifier = createWorkshopScriptReviewClassifier({
    AI: { run } as unknown as Ai,
    DAOYUAN_ENVIRONMENT: 'preview',
  });

  await expect(classifier.decide(call)).resolves.toEqual({
    kind: 'answered',
    body: { model: 'gpt-6-luna', answers: [] },
  });
  expect(run).toHaveBeenCalledExactlyOnceWith(call.model, call.request, {
    gateway: {
      id: 'daoyuan-workshop-preview-script-review',
      metadata: call.metadata,
      requestTimeoutMs: 60_000,
      retries: { maxAttempts: 3, retryDelayMs: 1_000, backoff: 'exponential' },
      skipCache: true,
    },
  });
});

it('fails a request the gateway already retried without another step retry', async () => {
  const failure = new Error('AiError: 5007: upstream unavailable');
  const classifier = createWorkshopScriptReviewClassifier({
    AI: { run: vi.fn(async () => { throw failure; }) } as unknown as Ai,
    DAOYUAN_ENVIRONMENT: 'preview',
  });

  const rejection = classifier.decide(call);
  await expect(rejection).rejects.toBeInstanceOf(NonRetryableError);
  await expect(rejection).rejects.toMatchObject({ message: failure.message, cause: failure });
});
