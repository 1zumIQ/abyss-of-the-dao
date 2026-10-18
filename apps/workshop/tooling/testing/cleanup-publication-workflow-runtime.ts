import type { TestProject } from 'vitest/node';

import { cleanupPublicationWorkflowTestRoot } from './prepare-publication-workflow-runtime';

export const WORKFLOW_TEMP_ROOT_CONTEXT_KEY = 'workshopWorkflowTempRoot';
export const WORKFLOW_TEST_ROOT_CONTEXT_KEY = 'workshopWorkflowTestRoot';

declare module 'vitest' {
  export interface ProvidedContext {
    workshopWorkflowTempRoot: string;
    workshopWorkflowTestRoot: string;
  }
}

export function setup(project: TestProject): () => void {
  const context = project.getProvidedContext();
  const tempRoot = context[WORKFLOW_TEMP_ROOT_CONTEXT_KEY];
  const testRoot = context[WORKFLOW_TEST_ROOT_CONTEXT_KEY];

  return () => cleanupPublicationWorkflowTestRoot({ tempRoot, testRoot });
}
