import { beforeEach, expect, it, vi } from 'vitest';
import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import { z } from 'zod';

import type {
  ScriptReviewStepPolicy,
  ScriptReviewWorkflowStep,
} from '@daoyuan/script-review/workflow/analysis';
import {
  WorkshopScriptReviewWorkflow,
} from '@/platform/providers/cloudflare/workflows/script-review';

const mocks = vi.hoisted(() => ({
  analyse: vi.fn(),
  register: vi.fn(),
  report: vi.fn(),
}));

vi.mock('@/platform/script-review/analysis', () => ({
  createWorkshopScriptReviewAnalysis: () => mocks.analyse,
}));
vi.mock('@/platform/providers/cloudflare/observability', () => ({
  registerWorkshopObservability: mocks.register,
}));
vi.mock('@daoyuan/workshop-observability/server', () => ({
  reportWorkshopFailure: mocks.report,
}));

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const event = {
  payload: { schemaVersion: 1, data: { attemptId } },
  timestamp: new Date('2026-10-29T00:00:00.000Z'),
  instanceId: `script-review-${attemptId}`,
  workflowName: 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
};
const policy: ScriptReviewStepPolicy = {
  retries: { limit: 2, delay: '10 seconds', backoff: 'exponential' },
  timeout: '1 minute',
};

function createStep() {
  return {
    do: vi.fn(async (_name: string, _config: unknown, callback: () => Promise<unknown>) => callback()),
    prompt: vi.fn(async () => ({ reviewed: true })),
  };
}

function createWorkflow() {
  return new WorkshopScriptReviewWorkflow({} as never, {} as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('declares its own run, which the Agents SDK wraps with the Agent context', () => {
  expect(Object.hasOwn(WorkshopScriptReviewWorkflow.prototype, 'run')).toBe(true);
});

it('hands the durable input, its run ID and the Workflow step to the analysis core', async () => {
  const outcome = { attemptId, status: 'failed' };
  const output = z.object({ reviewed: z.boolean() });
  mocks.analyse.mockImplementation(async (_run: unknown, step: ScriptReviewWorkflowStep) => {
    await expect(step.do('start analysis', policy, async () => 'started')).resolves.toBe('started');
    await expect(step.prompt('review', { prompt: 'Review the scripts', output, timeout: '30 minutes' }))
      .resolves.toEqual({ reviewed: true });
    return outcome;
  });
  const step = createStep();

  await expect(createWorkflow().run(event, step as unknown as ThinkWorkflowStep)).resolves.toBe(outcome);
  expect(mocks.register).toHaveBeenCalledOnce();
  expect(mocks.analyse).toHaveBeenCalledExactlyOnceWith(
    { payload: event.payload, workflowRunId: event.instanceId },
    expect.anything(),
  );
  expect(step.do).toHaveBeenCalledExactlyOnceWith('start analysis', policy, expect.any(Function));
  expect(step.prompt).toHaveBeenCalledExactlyOnceWith(
    'review',
    { prompt: 'Review the scripts', output, timeout: '30 minutes' },
  );
  expect(mocks.report).not.toHaveBeenCalled();
});

it('reports a run that ends with its attempt unsettled and rethrows it', async () => {
  const failure = new Error('Workshop database unavailable');
  mocks.analyse.mockRejectedValue(failure);

  await expect(createWorkflow().run(event, createStep() as unknown as ThinkWorkflowStep))
    .rejects.toBe(failure);
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'run_script_review_workflow',
    executionId: event.instanceId,
    actionId: attemptId,
  });
});
