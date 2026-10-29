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

it('keeps derived views in its review workspace and reads a missing one as absent', async () => {
  const files = new Map<string, string>();
  const missing = Object.assign(new Error('no such path'), { code: 'ENOENT' });
  const fs = {
    rm: vi.fn(async (path: string) => {
      for (const file of [...files.keys()]) if (file.startsWith(`${path}/`)) files.delete(file);
    }),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async (path: string, content: string) => {
      files.set(path, content);
    }),
    readFile: vi.fn(async (path: string) => {
      const content = files.get(path);
      if (content === undefined) throw missing;
      return content;
    }),
  };
  const agent = createAgent();
  Object.defineProperty(agent, 'workspace', { value: { fs } });
  const view = { entryId: 'entry_019b1022-8a8e-7a86-96e8-3d458ac32001', derivedViewId: 'webcrack.module-1' };
  const path = `/workspace/review/derived/${view.entryId}/webcrack.module-1.js`;

  await agent.writeDerivedView(view, 'decoded()');
  expect(fs.mkdir).toHaveBeenCalledWith(`/workspace/review/derived/${view.entryId}`, { recursive: true });
  await expect(agent.readDerivedView(view)).resolves.toBe('decoded()');
  expect(fs.readFile).toHaveBeenCalledWith(path, 'utf8');

  await agent.clearDerivedViews();
  expect(fs.rm).toHaveBeenCalledWith('/workspace/review/derived', { recursive: true, force: true });
  await expect(agent.readDerivedView(view)).resolves.toBeNull();
  // A path that escapes the attempt's view directory is refused.
  await expect(agent.writeDerivedView({ ...view, derivedViewId: '../escape' }, 'x')).rejects.toThrow();
});
