import { expect, it, vi } from 'vitest';

import {
  WorkshopResponseStoreRetentionWorkflow,
} from '@/platform/providers/cloudflare/workflows/response-store-retention';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';

type RetentionEnvironment = ConstructorParameters<typeof WorkshopResponseStoreRetentionWorkflow>[1];

function startRetention(flag: string | undefined) {
  // An empty reader makes an enabled run stop right after reading it.
  const reader = vi.fn(() => '');
  const list = vi.fn();
  const environment = {
    DAOYUAN_WORKSHOP_ZONE_ENABLED: flag,
    get RESPONSE_STORE_READER() { return reader(); },
    CACHE_BODIES: { list },
  };
  const harness = createRecordingWorkflowStep();
  const workflow = new WorkshopResponseStoreRetentionWorkflow(
    createWorkflowEntrypointTestContext(),
    environment as unknown as RetentionEnvironment,
  );
  const run = workflow.run({} as Parameters<typeof workflow.run>[0], harness.step);
  return { run, reader, list, harness };
}

it.each([undefined, 'false', 'TRUE', ''])('fails closed without reading the reader when the zone flag is %j', async (flag) => {
  const { run, reader, list, harness } = startRetention(flag);

  await expect(run).rejects.toThrow();
  expect(reader).not.toHaveBeenCalled();
  expect(list).not.toHaveBeenCalled();
  expect(harness.stepNames()).toEqual([]);
});

it('hands an enabled Workshop to the shared retention run', async () => {
  const { run, reader } = startRetention('true');

  await expect(run).rejects.toThrow();
  expect(reader).toHaveBeenCalledOnce();
});
