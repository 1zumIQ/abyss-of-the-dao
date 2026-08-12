import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { workflow } from '@workflow/vitest';
import { defineConfig } from 'vitest/config';

import {
  preparePublicationWorkflowTestRuntime,
} from './tooling/testing/prepare-publication-workflow-runtime';
import {
  WORKFLOW_TEMP_ROOT_CONTEXT_KEY,
  WORKFLOW_TEST_ROOT_CONTEXT_KEY,
} from './tooling/testing/cleanup-publication-workflow-runtime';

const workflowStepServiceDouble = fileURLToPath(
  new URL('./tooling/testing/workflow-step-service.ts', import.meta.url),
);
const workshopSource = fileURLToPath(new URL('./src', import.meta.url));
const workflowTempRoot = fileURLToPath(
  new URL('./.tmp/workflow-vitest/', import.meta.url),
);
const workflowTestRoot = join(workflowTempRoot, `${process.pid}`);
const workflowRuntimeRoot = join(workflowTestRoot, 'runtime');

export default defineConfig({
  plugins: [
    {
      name: 'workshop:prepare-publication-workflow-test-runtime',
      configResolved() {
        preparePublicationWorkflowTestRuntime({
          runtimeRoot: workflowRuntimeRoot,
          sourceRoot: workshopSource,
          stepServiceDouble: workflowStepServiceDouble,
          tempRoot: workflowTempRoot,
          testRoot: workflowTestRoot,
        });
      },
    },
    workflow({
      cwd: workflowRuntimeRoot,
      rootDir: workflowTestRoot,
    }),
  ],
  resolve: {
    alias: [
      {
        find: /^@\/modules\/publication\/workflow\/step-service$/u,
        replacement: workflowStepServiceDouble,
      },
      {
        find: /^@\/modules\/validation\/workflow\/step-service$/u,
        replacement: workflowStepServiceDouble,
      },
      {
        find: '@',
        replacement: workshopSource,
      },
      {
        find: /^server-only$/u,
        replacement: '@daoyuan/config/testing/server-only',
      },
    ],
  },
  test: {
    globals: false,
    clearMocks: true,
    environment: 'node',
    pool: 'forks',
    include: ['src/**/*.workflow.integration.test.ts'],
    setupFiles: ['@daoyuan/config/testing/fail-on-unexpected-console'],
    globalSetup: ['./tooling/testing/cleanup-publication-workflow-runtime.ts'],
    provide: {
      [WORKFLOW_TEMP_ROOT_CONTEXT_KEY]: workflowTempRoot,
      [WORKFLOW_TEST_ROOT_CONTEXT_KEY]: workflowTestRoot,
    },
    testTimeout: 60_000,
    hookTimeout: 60_000,
    retry: 0,
  },
});
