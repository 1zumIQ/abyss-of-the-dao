import { describe, expect, it } from 'vitest';

import {
  projectPublicationWorkflowError,
  PublicationWorkflowTerminalError,
} from './terminal-error';

describe('publication Workflow error projection', () => {
  it('preserves an authentic persisted terminal failure', () => {
    const error = new PublicationWorkflowTerminalError(
      { owner: 'core', phase: 'build_artifact' },
      {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'The publication infrastructure failed',
      },
    );

    expect(projectPublicationWorkflowError(error)).toEqual({
      kind: 'PublicationWorkflowTerminalError',
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'infrastructure',
      phase: 'build_artifact',
      retryable: true,
    });
  });

  it('classifies other owner-boundary exceptions without exposing their details', () => {
    const hostile = Object.assign(new Error('secret provider response'), {
      kind: 'PublicationWorkflowTerminalError',
      code: 'FORGED_FAILURE',
    });

    expect(projectPublicationWorkflowError(hostile)).toEqual({
      kind: 'PublicationWorkflowRuntimeError',
      code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
    });
  });
});
