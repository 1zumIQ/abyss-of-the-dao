import 'server-only';

import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';

import {
  workshopWorkflowDispatchFailureCodec,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchWork,
} from './contract';

export type WorkshopWorkflowDispatchClaim = Readonly<{
  work: WorkshopWorkflowDispatchWork;
  leaseToken: string;
  dispatchAttemptCount: number;
  expectedWorkflowRunId: string | null;
  deadlineAt: Date | null;
}>;

export type WorkshopWorkflowDispatchAcknowledgement =
  | Readonly<{ status: 'acknowledged' }>
  | Readonly<{ status: 'lost' }>;

/** Lease, acknowledgement and start-failure writes of Validation runs; Validation implements it. */
export interface WorkshopWorkflowDispatchValidationPersistence<Transaction> {
  claimValidation(
    transaction: Transaction,
    validationRunId: string,
  ): Promise<WorkshopWorkflowDispatchClaim | null>;
  acknowledgeValidation(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowDispatchAcknowledgement>;
  failValidation(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<boolean>;
}

/** Lease, acknowledgement and start-failure writes of publication attempts; Publication implements it. */
export interface WorkshopWorkflowDispatchPublicationPersistence<Transaction> {
  claimPublication(
    transaction: Transaction,
    releasePublicationId: string,
  ): Promise<WorkshopWorkflowDispatchClaim | null>;
  acknowledgePublication(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowDispatchAcknowledgement>;
  failPublication(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<boolean>;
}

/** Lease, acknowledgement and start-failure writes of Script Review attempts; Script Review implements it. */
export interface WorkshopWorkflowDispatchScriptReviewPersistence<Transaction> {
  claimScriptReview(
    transaction: Transaction,
    attemptId: string,
  ): Promise<WorkshopWorkflowDispatchClaim | null>;
  acknowledgeScriptReview(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowDispatchAcknowledgement>;
  failScriptReview(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<boolean>;
}

export type WorkshopWorkflowDispatchPersistence<Transaction> =
  & WorkshopWorkflowDispatchValidationPersistence<Transaction>
  & WorkshopWorkflowDispatchPublicationPersistence<Transaction>
  & WorkshopWorkflowDispatchScriptReviewPersistence<Transaction>;

/** The persisted dispatch failure envelope and its identity hash. */
export function encodeWorkshopWorkflowDispatchFailure(failure: WorkshopWorkflowDispatchFailure) {
  const envelope = workshopWorkflowDispatchFailureCodec.encode(failure);
  return Object.freeze({ envelope, hash: canonicalJsonSha256(envelope) });
}
