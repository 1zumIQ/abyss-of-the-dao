import type {
  WorkshopAuthorSubmitDraftOutcomeTransportV1,
  WorkshopAuthorValidationRunTransportV1,
} from '@/modules/validation/domain';

/**
 * A committed validate or submit command, from the release workspace or an
 * agent tool. Both change release state that every editor surface reads.
 */
export type DraftReleaseCommandResult =
  | Readonly<{ command: 'validate_draft'; run: WorkshopAuthorValidationRunTransportV1 }>
  | Readonly<{
    command: 'submit_draft';
    outcome: WorkshopAuthorSubmitDraftOutcomeTransportV1;
  }>;
