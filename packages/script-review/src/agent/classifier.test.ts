import { NonRetryableError } from 'cloudflare:workflows';
import { expect, it, vi } from 'vitest';

import { AGENT_MODEL_REQUEST_RETRY } from '@daoyuan/agent-runtime/model-retry';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { SCRIPT_REVIEW_RISK_QUESTIONS } from '@daoyuan/script-review/workflow/classifier';

import { createScriptReviewGatewayClassifier } from './classifier';

const call = {
  model: 'openai/decisions',
  request: { input: [{ role: 'user', content: [] }], questions: SCRIPT_REVIEW_RISK_QUESTIONS },
  metadata: { attemptId: 'attempt', entryId: 'entry', questionSetId: 'script-review-risk-v1' },
  timeoutMs: 60_000,
  retries: AGENT_MODEL_REQUEST_RETRY,
  budgetMs: 183_000,
} satisfies Parameters<ReturnType<typeof createScriptReviewGatewayClassifier>['decide']>[0];

it('asks the gateway to retry the request as the call says, never from its cache', async () => {
  const run = vi.fn(async () => ({ model: 'gpt-6-luna', answers: [] }));
  const classifier = createScriptReviewGatewayClassifier({ ai: { run } as unknown as Ai, gateway: 'review-gateway' });

  await expect(classifier.decide(call)).resolves.toEqual({
    kind: 'answered',
    body: { model: 'gpt-6-luna', answers: [] },
  });
  expect(run).toHaveBeenCalledExactlyOnceWith(call.model, call.request, {
    signal: expect.any(AbortSignal),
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

/** A gateway whose request is still running, and resolves `requested` once it started. */
function heldGateway(options: Readonly<{ honorsSignal: boolean }>) {
  let started!: () => void;
  const requested = new Promise<void>((resolve) => { started = resolve; });
  const run = vi.fn((_model: string, _request: unknown, { signal }: { signal: AbortSignal }) => {
    started();
    return new Promise((_resolve, reject) => {
      if (options.honorsSignal) signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  return { ai: { run } as unknown as Ai, run, requested };
}

it.each([
  ['aborts', true],
  ['abandons', false],
])('%s a request still running when its budget ends and settles a timeout', async (_label, honorsSignal) => {
  const test = makeTestRunner();
  const { ai, run, requested } = heldGateway({ honorsSignal });
  const classifier = createScriptReviewGatewayClassifier({ ai, gateway: 'review-gateway' }, { runner: test.runner });

  const result = classifier.decide(call);
  await requested;
  await test.advance(call.budgetMs - 1);
  expect(run.mock.calls[0]![2].signal.aborted).toBe(false);
  await test.advance(1);

  await expect(result).resolves.toEqual({ kind: 'timed_out' });
  expect(run.mock.calls[0]![2].signal.aborted).toBe(true);
  await test.dispose();
});

it('rejects with the caller\'s abort reason while the gateway is still answering', async () => {
  const test = makeTestRunner();
  const { ai, requested } = heldGateway({ honorsSignal: true });
  const classifier = createScriptReviewGatewayClassifier({ ai, gateway: 'review-gateway' }, { runner: test.runner });
  const turn = new AbortController();

  const result = classifier.decide({ ...call, signal: turn.signal });
  await requested;
  turn.abort(new Error('turn ended'));

  await expect(result).rejects.toBe(turn.signal.reason);
  await test.dispose();
});
