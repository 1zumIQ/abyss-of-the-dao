import 'server-only';

import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import type { PublicationEvidenceRow } from '@daoyuan/publication/server/publication-evidence';
import { sha256CanonicalJson } from '@daoyuan/validation/server/canonical';

import {
  authoringReadIntegrityFailure as integrityFailure,
  type AuthoringDraftContextRow,
} from './draft-read-context';
import { projectAuthoringPublication } from './publication-read-evidence';
import { projectAuthorPublicationStage } from './publication-projection';
import { decodeAuthoringRejection } from './rejection-read-evidence';
import { WorkshopAuthoringReadModelError } from './read-model';

type DecisionOutcome = 'approved' | 'rejected';

/** The workflow, review and publication evidence the editor reads for one Draft. */
export type EditorLineageRow = Pick<
  AuthoringDraftContextRow,
  'workflowStatus' | 'submissionId' | 'revisedFromSubmissionId'
> & Readonly<{
  decisionId: string | null;
  decisionOutcome: DecisionOutcome | null;
  decisionDetailsEnvelope: unknown;
  decisionDetailsHash: string | null;
  decidedAt: Date | null;
  revisedSubmissionId: string | null;
  revisedDecisionId: string | null;
  revisedDecisionOutcome: DecisionOutcome | null;
  revisedDecisionDetailsEnvelope: unknown;
  revisedDecisionDetailsHash: string | null;
  revisedDecidedAt: Date | null;
}> & PublicationEvidenceRow;

type AuthoringRejection = ReturnType<typeof projectEditorRejection>;

type AuthoringPublication = NonNullable<ReturnType<typeof projectAuthoringPublication>>;

type AuthoringEditorStage =
  | Exclude<AuthoringDraftContextRow['workflowStatus'], 'approved' | 'published'>
  | ReturnType<typeof projectAuthorPublicationStage>;

/** What the lineage check verified, so one read projects each piece of evidence once. */
export type VerifiedEditorLineage = Readonly<{
  stage: AuthoringEditorStage;
  /** The rejection decoded for a rejected workflow; other workflows leave it unread. */
  rejection: AuthoringRejection | undefined;
  publication: AuthoringPublication | null;
}>;

// The editor response carries only the rejection text.
function decodeRejection(
  evidence: Parameters<typeof decodeAuthoringRejection>[0],
) {
  const { reason, feedback } = decodeAuthoringRejection(evidence);
  return { reason, feedback };
}

/** The rejection the Draft answers: its revision source's, or its own submission's. */
export function projectEditorRejection(row: EditorLineageRow) {
  if (row.revisedFromSubmissionId) {
    if (row.revisedSubmissionId !== row.revisedFromSubmissionId) {
      return integrityFailure('Workshop revision source submission is missing');
    }
    return decodeRejection({
      submissionId: row.revisedSubmissionId,
      decisionId: row.revisedDecisionId,
      outcome: row.revisedDecisionOutcome,
      detailsEnvelope: row.revisedDecisionDetailsEnvelope,
      detailsHash: row.revisedDecisionDetailsHash,
      decidedAt: row.revisedDecidedAt,
    });
  }
  if (row.decisionId === null && row.decisionOutcome === null) return null;
  if (row.decisionOutcome !== 'rejected') return null;
  return decodeRejection({
    submissionId: row.submissionId,
    decisionId: row.decisionId,
    outcome: row.decisionOutcome,
    detailsEnvelope: row.decisionDetailsEnvelope,
    detailsHash: row.decisionDetailsHash,
    decidedAt: row.decidedAt,
  });
}

function assertApprovedDecision(row: EditorLineageRow): void {
  if (
    !row.submissionId
    || !row.decisionId
    || row.decisionOutcome !== 'approved'
    || row.decisionDetailsEnvelope === null
    || !row.decisionDetailsHash
    || !row.decidedAt
  ) {
    return integrityFailure('Approved Workshop decision lineage is incomplete');
  }
  try {
    if (
      sha256CanonicalJson(row.decisionDetailsEnvelope).sha256
      !== row.decisionDetailsHash
      || reviewDecisionDetailsCodec.decode(row.decisionDetailsEnvelope).data.outcome
        !== 'approved'
    ) {
      return integrityFailure('Approved Workshop decision details do not match');
    }
  } catch (error) {
    if (error instanceof WorkshopAuthoringReadModelError) throw error;
    return integrityFailure('Approved Workshop decision is not current-readable', { cause: error });
  }
}

/**
 * Checks that the workflow's submission, decision and publication evidence
 * agree with its status, and returns what it projected on the way.
 */
export function verifyEditorLineage(row: EditorLineageRow): VerifiedEditorLineage {
  const hasSubmission = row.submissionId !== null;
  const hasDecision = row.decisionId !== null || row.decisionOutcome !== null;
  const hasPublication = row.releasePublicationId !== null;

  if (row.workflowStatus === 'draft') {
    if (hasSubmission || hasDecision || hasPublication) {
      return integrityFailure('Editable Workshop workflow carries terminal evidence', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return { stage: 'draft', rejection: undefined, publication: null };
  }
  if (!hasSubmission) {
    return integrityFailure('Non-draft Workshop workflow has no submission', {
      releasePublicationId: row.releasePublicationId ?? undefined,
    });
  }
  if (row.workflowStatus === 'awaiting_review') {
    if (hasDecision || hasPublication) {
      return integrityFailure('Pending Workshop review carries a decision', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return { stage: 'awaiting_review', rejection: undefined, publication: null };
  }
  if (row.workflowStatus === 'rejected') {
    if (row.decisionOutcome !== 'rejected' || hasPublication) {
      return integrityFailure('Rejected Workshop workflow lineage is inconsistent', {
        releasePublicationId: row.releasePublicationId ?? undefined,
      });
    }
    return { stage: 'rejected', rejection: projectEditorRejection(row), publication: null };
  }

  assertApprovedDecision(row);
  const publication = projectAuthoringPublication(row);
  if (!hasPublication || !publication) {
    return integrityFailure('Approved Workshop publication state is inconsistent', {
      releasePublicationId: row.releasePublicationId ?? undefined,
    });
  }
  try {
    return {
      stage: projectAuthorPublicationStage(row.workflowStatus, publication.status),
      rejection: undefined,
      publication,
    };
  } catch (cause) {
    return integrityFailure('Approved Workshop publication state is inconsistent', {
      cause, releasePublicationId: publication.releasePublicationId,
    });
  }
}
