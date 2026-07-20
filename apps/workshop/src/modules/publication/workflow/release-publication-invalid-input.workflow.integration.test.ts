import { afterEach, expect, it } from 'vitest';
import { WorkflowRunFailedError } from 'workflow/errors';
import { getRun, start } from 'workflow/api';

import type {
  PublicationWorkflowResultEnvelopeV1,
} from '@/modules/publication/domain';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestInput,
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('rejects malformed durable input before the first business step', async () => {
  const { service, registryService } = installPublicationWorkflowTestContext();
  const started = await start(releasePublicationWorkflow, [{
    schemaVersion: 2,
    data: publicationWorkflowTestInput,
  }]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

  const failure: unknown = await run.returnValue.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(WorkflowRunFailedError.is(failure)).toBe(true);
  await expect(run.status).resolves.toBe('failed');
  for (const operation of Object.values(service)) {
    expect(operation).not.toHaveBeenCalled();
  }
  for (const operation of Object.values(registryService)) {
    expect(operation).not.toHaveBeenCalled();
  }
});
