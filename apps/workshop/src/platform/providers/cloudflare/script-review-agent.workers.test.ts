import { expect, it, vi } from 'vitest';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';

import { WorkshopScriptReviewAgent } from './script-review-agent';

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
const workflowRunId = `script-review-${attemptId}`;

function createAgent() {
  return new WorkshopScriptReviewAgent({} as never, {} as never);
}

it('starts the attempt Workflow under its stable run ID with the named Agent binding', async () => {
  const agent = createAgent();
  const runWorkflow = vi.spyOn(agent, 'runWorkflow').mockResolvedValue(workflowRunId);

  await expect(agent.startAnalysis(attemptId, workflowRunId)).resolves.toBe(workflowRunId);
  expect(runWorkflow).toHaveBeenCalledExactlyOnceWith(
    'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
    scriptReviewWorkflowInputCodec.encode({ attemptId }),
    { id: workflowRunId, agentBinding: 'WORKSHOP_SCRIPT_REVIEW_AGENT', metadata: { attemptId } },
  );
});

it('answers a redelivered start with the run it created and surfaces any other failure', async () => {
  const agent = createAgent();
  const failure = new Error('Workflow instance already exists');
  vi.spyOn(agent, 'runWorkflow').mockRejectedValue(failure);
  const getWorkflow = vi.spyOn(agent, 'getWorkflow')
    .mockReturnValueOnce({ workflowId: workflowRunId } as ReturnType<typeof agent.getWorkflow>);

  await expect(agent.startAnalysis(attemptId, workflowRunId)).resolves.toBe(workflowRunId);
  expect(getWorkflow).toHaveBeenCalledWith(workflowRunId);
  await expect(agent.startAnalysis(attemptId, workflowRunId)).rejects.toBe(failure);
});
