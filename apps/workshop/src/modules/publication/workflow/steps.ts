import 'server-only';

import {
  FatalError,
  getStepMetadata,
  getWorkflowMetadata,
  RetryableError,
} from 'workflow';

import type {
  PublicationWorkflowArtifactStepOutputEnvelopeV1,
  PublicationWorkflowAssetStepOutputEnvelopeV1,
  PublicationWorkflowAssetWorkStepOutputEnvelopeV1,
  PublicationWorkflowClaimStepOutputEnvelopeV1,
  PublicationWorkflowFailureRecordStepResultEnvelopeV1,
  PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1,
  PublicationWorkflowPublishRegistryStepOutputEnvelopeV1,
} from '@/modules/publication/domain';
import { reportProjectedWorkshopFailure } from '@/platform/observability/server';
import {
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';

export { PUBLICATION_WORKFLOW_STEP_MAX_RETRIES };

function singleArgument(
  rawArguments: readonly unknown[],
  invalidMessage: string,
): unknown {
  if (rawArguments.length !== 1) throw new FatalError(invalidMessage);
  return rawArguments[0];
}

function operationContext() {
  return {
    workflowRunId: getWorkflowMetadata().workflowRunId,
    attempt: getStepMetadata().attempt,
  };
}

function rethrowOperationError(error: unknown): never {
  if (error instanceof PublicationWorkflowBoundaryError) {
    throw new FatalError(error.message);
  }
  if (error instanceof PublicationWorkflowRetryError) {
    throw error.retryAfterMs === undefined
      ? new RetryableError(error.message)
      : new RetryableError(error.message, { retryAfter: error.retryAfterMs });
  }
  throw error;
}

export async function registerPublicationAttemptStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowClaimStepOutputEnvelopeV1> {
  'use step';

  const { registerPublicationAttemptOperation } = await import('./operations');
  return registerPublicationAttemptOperation(
    singleArgument(rawArguments, 'Publication Workflow input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
registerPublicationAttemptStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function listUnverifiedPublicationAssetsStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowAssetWorkStepOutputEnvelopeV1> {
  'use step';

  const { listUnverifiedPublicationAssetsOperation } = await import('./operations');
  return listUnverifiedPublicationAssetsOperation(
    singleArgument(rawArguments, 'Publication Workflow claimed step input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
listUnverifiedPublicationAssetsStep.maxRetries =
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function publishPublicationAssetStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowAssetStepOutputEnvelopeV1> {
  'use step';

  const { publishPublicationAssetOperation } = await import('./operations');
  return publishPublicationAssetOperation(
    singleArgument(rawArguments, 'Publication Workflow asset work input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
publishPublicationAssetStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function buildPublicationArtifactStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowArtifactStepOutputEnvelopeV1> {
  'use step';

  const { buildPublicationArtifactOperation } = await import('./operations');
  return buildPublicationArtifactOperation(
    singleArgument(rawArguments, 'Publication Workflow claimed step input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
buildPublicationArtifactStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function prepareRegistryPublicationStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1> {
  'use step';

  const { prepareRegistryPublicationOperation } = await import('./operations');
  return prepareRegistryPublicationOperation(
    singleArgument(rawArguments, 'Publication Workflow claimed step input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
prepareRegistryPublicationStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function publishRegistrySnapshotStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowPublishRegistryStepOutputEnvelopeV1> {
  'use step';

  const { publishRegistrySnapshotOperation } = await import('./operations');
  return publishRegistrySnapshotOperation(
    singleArgument(rawArguments, 'Registry publication Workflow step input is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
publishRegistrySnapshotStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function recordPublicationExecutionFailureStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowFailureRecordStepResultEnvelopeV1> {
  'use step';

  const { recordPublicationExecutionFailureOperation } = await import('./operations');
  return recordPublicationExecutionFailureOperation(
    singleArgument(rawArguments, 'Publication Workflow failure record is invalid'),
    operationContext(),
  ).catch(rethrowOperationError);
}
recordPublicationExecutionFailureStep.maxRetries =
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function reportPublicationWorkflowFailureStep(
  projectedError: unknown,
): Promise<boolean> {
  'use step';

  return reportProjectedWorkshopFailure(projectedError, {
    level: 'error',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
  });
}
