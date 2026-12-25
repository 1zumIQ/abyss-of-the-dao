import { beforeEach, expect, it, vi } from 'vitest';
import type { ThinkWorkflowStep } from '@cloudflare/think/workflows';
import * as z from 'zod';

import type { WikiGenerationLaneResult, WikiGenerationStep } from '@daoyuan/wiki-authoring/agent/generation';

import { WorkshopWikiGenerationWorkflowBase } from '@/platform/providers/cloudflare/workflows/wiki-generation';

const mocks = vi.hoisted(() => ({
  lane: vi.fn(),
  register: vi.fn(),
  report: vi.fn(),
}));

vi.mock('@daoyuan/wiki-authoring/agent/generation', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/wiki-authoring/agent/generation')>(),
  runWikiGenerationLane: mocks.lane,
}));
vi.mock('@/platform/providers/cloudflare/observability-server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/providers/cloudflare/observability-server')>(),
  registerWorkshopObservability: mocks.register,
}));
vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  reportWorkshopFailure: mocks.report,
}));
vi.mock('@/platform/providers/cloudflare/wiki-generation-runtime', () => ({
  createWorkshopWikiGenerationLaneRuntime: () => ({}),
}));

const runId = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const event = {
  payload: { schemaVersion: 2, data: { runId } },
  timestamp: new Date('2026-12-01T00:00:00.000Z'),
  instanceId: `wiki-generation-${runId}`,
  workflowName: 'WORKSHOP_WIKI_GENERATION_WORKFLOW',
};
const result: WikiGenerationLaneResult = {
  runId, lane: 1, packageId: 'mod:daoyuan', version: '5.6',
  status: 'completed', model: null, sdkRevision: null, entries: [], usage: null, startedAt: 0, finishedAt: 0,
};

/** Behaves as the runtime's RPC step does: its methods can be called, but not bound. */
function createStep(answer: unknown) {
  return {
    do: vi.fn(async (_name: string, ...rest: unknown[]) => (rest.at(-1) as () => Promise<unknown>)()),
    prompt: vi.fn(async () => answer),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

it('prompts the lane\'s Agent under the group\'s own deadline, which alone cancels its submission', async () => {
  const output = z.object({ entries: z.array(z.string()) });
  const answer = { entries: [] };
  mocks.lane.mockImplementation(async (_payload: unknown, step: WikiGenerationStep) => {
    await expect(step.prompt('group 1: write', { prompt: 'Write the entries', output, timeout: '10 minutes' }))
      .resolves.toBe(answer);
    return result;
  });
  const step = createStep(answer);
  const workflow = new WorkshopWikiGenerationWorkflowBase({} as never, {} as never);
  // The SDK supplies the lane's Agent stub once the Agent started the run.
  Object.defineProperty(workflow, 'agent', { value: { cancelSubmission: vi.fn() } });

  await expect(workflow.run(event, step as unknown as ThinkWorkflowStep)).resolves.toBe(result);
  expect(step.prompt).toHaveBeenCalledExactlyOnceWith('group 1: write', {
    prompt: 'Write the entries', output, timeout: '10 minutes', cancelOnTimeout: false,
  });
});
