import { expect, it } from 'vitest';

import worker, {
  WorkshopReleasePublicationWorkflow,
  WorkshopValidationWorkflow,
} from '@/app/cloudflare-worker';
import {
  WorkshopReleasePublicationWorkflow as PublicationWorkflowClass,
} from '@/platform/providers/cloudflare/workflows/publication';
import {
  WorkshopValidationWorkflow as ValidationWorkflowClass,
} from '@/platform/providers/cloudflare/workflows/validation';

it('re-exports both Workflow entrypoint classes and worker handlers', () => {
  expect(WorkshopReleasePublicationWorkflow).toBe(PublicationWorkflowClass);
  expect(WorkshopValidationWorkflow).toBe(ValidationWorkflowClass);
  expect(typeof worker.fetch).toBe('function');
  expect(typeof worker.scheduled).toBe('function');
  expect(typeof worker.queue).toBe('function');
});
