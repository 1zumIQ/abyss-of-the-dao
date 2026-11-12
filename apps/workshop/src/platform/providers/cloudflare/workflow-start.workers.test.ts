import { expect, it, vi } from 'vitest';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';

import { startWorkshopWorkflow } from './workflow-start';

const { getAgentByName } = vi.hoisted(() => ({ getAgentByName: vi.fn() }));
vi.mock('agents', () => ({ getAgentByName }));

const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';

it('reuses the same validation execution when the create response is lost', async () => {
  const instances = new Map<string, unknown>();
  const workflow = {
    async create({ id, params }: WorkflowInstanceCreateOptions) {
      if (id === undefined || instances.has(id)) throw new Error('instance already exists');
      instances.set(id, params);
      throw new Error('response lost after create');
    },
    async get(id: string) {
      if (!instances.has(id)) throw new Error('instance does not exist');
      return { status: async () => ({ status: 'errored' }) };
    },
  };
  const bindings = { WORKSHOP_VALIDATION_WORKFLOW: workflow } as unknown as CloudflareEnv;
  const work = { kind: 'validation', validationRunId } as const;
  await startWorkshopWorkflow(work, bindings);
  await startWorkshopWorkflow(work, bindings);
  expect([...instances.keys()]).toEqual([`validation-${validationRunId}`]);
  expect(validationExecutionWorkflowInputCodec.decode(
    instances.get(`validation-${validationRunId}`),
  ).data).toEqual({ validationRunId });
});

it('leaves a failed start with no instance for maintenance to retry', async () => {
  const failure = new Error('Workflow binding unavailable');
  const workflow = {
    create: async () => { throw failure; },
    get: async () => { throw new Error('instance does not exist'); },
  };
  await expect(startWorkshopWorkflow(
    { kind: 'validation', validationRunId },
    { WORKSHOP_VALIDATION_WORKFLOW: workflow } as unknown as CloudflareEnv,
  )).rejects.toBe(failure);
});

it('starts a Script Review attempt through the Agent addressed by its execution ID', async () => {
  const namespace = {};
  const startAnalysis = vi.fn(async () => undefined);
  getAgentByName.mockResolvedValueOnce({ startAnalysis });
  await startWorkshopWorkflow(
    { kind: 'script_review', attemptId },
    { WORKSHOP_SCRIPT_REVIEW_AGENT: namespace } as unknown as CloudflareEnv,
  );
  expect(getAgentByName).toHaveBeenCalledWith(namespace, attemptId);
  expect(startAnalysis).toHaveBeenCalledOnce();
});
