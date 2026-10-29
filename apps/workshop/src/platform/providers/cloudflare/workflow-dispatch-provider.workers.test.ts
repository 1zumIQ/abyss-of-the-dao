import { env } from 'cloudflare:workers';
import { afterEach, expect, it, vi } from 'vitest';

import {
  publicationWorkflowInputCodec,
} from '@daoyuan/publication/domain';
import {
  validationExecutionWorkflowInputCodec,
} from '@daoyuan/validation/domain';

import { workshopWorkflowDispatchProvider } from './workflow-dispatch-provider';

const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
const dispatchId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';

function binding(options: Readonly<{
  create?: () => Promise<{ id: string }>;
  status?: string;
}>) {
  const restart = vi.fn(async () => undefined);
  const workflow = {
    create: vi.fn(options.create ?? (async ({ id }: { id: string }) => ({ id }))),
    get: vi.fn(async (id: string) => ({
      id,
      status: async () => ({ status: options.status ?? 'unknown' }),
      restart,
    })),
  };
  return { workflow, restart };
}

function bind(name: 'WORKSHOP_VALIDATION_WORKFLOW' | 'WORKSHOP_PUBLICATION_WORKFLOW', workflow: unknown) {
  Object.assign(env, { [name]: workflow });
}

afterEach(() => {
  for (const key of Object.keys(env)) delete (env as unknown as Record<string, unknown>)[key];
});

it('creates a per-dispatch validation instance with the durable input', async () => {
  const { workflow } = binding({});
  bind('WORKSHOP_VALIDATION_WORKFLOW', workflow);

  await expect(workshopWorkflowDispatchProvider.start({
    kind: 'validation',
    validationRunId,
    dispatchId,
  })).resolves.toEqual({
    workflowRunId: `validation-${validationRunId}-${dispatchId}`,
  });
  expect(workflow.create).toHaveBeenCalledWith({
    id: `validation-${validationRunId}-${dispatchId}`,
    params: validationExecutionWorkflowInputCodec.encode({ validationRunId }),
  });
});

it('resumes an existing failed publication instance after an ID collision', async () => {
  const { workflow, restart } = binding({
    create: async () => { throw new Error('instance already exists'); },
    status: 'errored',
  });
  bind('WORKSHOP_PUBLICATION_WORKFLOW', workflow);

  await expect(workshopWorkflowDispatchProvider.start({
    kind: 'publication',
    releasePublicationId,
    attemptId,
  })).resolves.toEqual({ workflowRunId: `publication-${attemptId}` });
  expect(workflow.create).toHaveBeenCalledWith({
    id: `publication-${attemptId}`,
    params: publicationWorkflowInputCodec.encode({ releasePublicationId, attemptId }),
  });
  expect(restart).toHaveBeenCalledOnce();
});

it('surfaces the create failure when no instance exists', async () => {
  const failure = new Error('provider unavailable');
  const { workflow, restart } = binding({
    create: async () => { throw failure; },
    status: 'unknown',
  });
  bind('WORKSHOP_VALIDATION_WORKFLOW', workflow);

  await expect(workshopWorkflowDispatchProvider.start({
    kind: 'validation',
    validationRunId,
    dispatchId,
  })).rejects.toBe(failure);
  expect(restart).not.toHaveBeenCalled();
});

it('starts no Workflow for a Script Review attempt before its runtime is configured', async () => {
  const validation = binding({});
  const publication = binding({});
  bind('WORKSHOP_VALIDATION_WORKFLOW', validation.workflow);
  bind('WORKSHOP_PUBLICATION_WORKFLOW', publication.workflow);

  await expect(workshopWorkflowDispatchProvider.start({
    kind: 'script_review',
    submissionId: '019b1022-8a8e-7a86-96e8-3d458ac37106',
    attemptId,
  })).rejects.toThrow('Script Review analysis runtime is not configured');
  expect(validation.workflow.create).not.toHaveBeenCalled();
  expect(publication.workflow.create).not.toHaveBeenCalled();
});
