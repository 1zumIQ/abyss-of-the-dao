import { NonRetryableError } from 'cloudflare:workflows';
import { expect, it, vi } from 'vitest';

import { AGENT_MODEL_REQUEST_RETRY } from '@daoyuan/agent-runtime/model-retry';

import { createScriptReviewGatewayClassifier } from './classifier';

const call = {
  model: 'openai/decisions',
  request: { input: [{ role: 'user', content: [] }], questions: [] },
  metadata: { attemptId: 'attempt', entryId: 'entry', questionSetId: 'script-review-risk-v1' },
  timeoutMs: 60_000,
  retries: AGENT_MODEL_REQUEST_RETRY,
} as unknown as Parameters<ReturnType<typeof createScriptReviewGatewayClassifier>['decide']>[0];

it('asks the gateway to retry the request as the call says, never from its cache', async () => {
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers: [] }));
  const classifier = createScriptReviewGatewayClassifier({ ai: { run } as unknown as Ai, gateway: 'review-gateway' });

  await expect(classifier.decide(call)).resolves.toEqual({
    kind: 'answered',
    body: { model: 'gpt-6-luna', answers: [] },
  });
  expect(run).toHaveBeenCalledExactlyOnceWith(call.model, call.request, {
    extraHeaders: { 'cf-aig-no-wholesale': 'true' },
    gateway: {
      id: 'review-gateway',
      metadata: call.metadata,
      requestTimeoutMs: 60_000,
      retries: { maxAttempts: 3, retryDelayMs: 1_000, backoff: 'exponential' },
      skipCache: true,
    },
  });
});

it('aborts the gateway call with the caller\'s signal', async () => {
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers: [] }));
  const classifier = createScriptReviewGatewayClassifier({ ai: { run } as unknown as Ai, gateway: 'review-gateway' });
  const { signal } = new AbortController();

  await classifier.decide({ ...call, signal });
  expect(run).toHaveBeenCalledExactlyOnceWith(call.model, call.request, expect.objectContaining({ signal }));
});

it('is unavailable without the AI binding', async () => {
  const classifier = createScriptReviewGatewayClassifier({ ai: undefined, gateway: 'review-gateway' });
  await expect(classifier.decide(call)).resolves.toEqual({ kind: 'unavailable' });
});

it('fails a request the gateway already retried without another step retry', async () => {
  const failure = new Error('AiError: 5007: upstream unavailable');
  const classifier = createScriptReviewGatewayClassifier({
    ai: { run: vi.fn(async () => { throw failure; }) } as unknown as Ai,
    gateway: 'review-gateway',
  });

  const rejection = classifier.decide(call);
  await expect(rejection).rejects.toBeInstanceOf(NonRetryableError);
  await expect(rejection).rejects.toMatchObject({ message: failure.message, cause: failure });
});

it('logs each answered call with its prompt-cache counters and opaque identities', async () => {
  const usage = { input_tokens: 189_069, input_tokens_details: { cache_write_tokens: 187_976, cached_tokens: 0 }, output_tokens: 6 };
  const classifier = createScriptReviewGatewayClassifier({
    ai: { run: vi.fn(async () => ({ model: 'gpt-6-luna', answers: [], usage })) } as unknown as Ai,
    gateway: 'review-gateway',
  });
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  try {
    await classifier.decide(call);
    expect(info).toHaveBeenCalledOnce();
    expect(JSON.parse(String(info.mock.calls[0]![0]))).toEqual({
      event: 'script_review.classifier_call',
      ...call.metadata,
      model: 'openai/decisions',
      usage: { inputTokens: 189_069, cacheReadTokens: 0, cacheWriteTokens: 187_976, outputTokens: 6 },
    });
  } finally {
    info.mockRestore();
  }
});
