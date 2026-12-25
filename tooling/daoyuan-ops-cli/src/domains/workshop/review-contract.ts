import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import * as z from 'zod';

import { defineOperationContract, inCli } from '../../kernel/operation';

const submissionId = z.uuidv7().describe('Review submission ID');
const publicationId = z.uuidv7().describe('Release publication ID');
const mutationToken = z.string().min(1).describe('Mutation token copied from the current submission detail');
// Mirrors the opaque token in Review's v1 decision command.
export const reviewAnalysisViewTokenFlag = z.string().min(1).max(256).regex(/^[A-Za-z0-9_-]+$/u).optional()
  .describe('Script Review viewToken from the report actually reviewed');
const note = z.string().min(1).max(2_000).optional().describe('Approval note');
const reason = z.string().min(1).max(4_000).describe('Rejection reason');

export { note as approvalNoteFlag, submissionId as submissionIdFlag };

export const WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS = 900;

export const workshopSubmissionListContract = defineOperationContract({
  id: 'workshop.submission.list', summary: 'List the Workshop review queue; use --all to read every page',
  input: z.strictObject({ target: targetSchema, packageType: z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]).default('all'), limit: z.string().regex(/^(?:[1-9]|[1-9]\d|100)$/u).default('50'), cursor: z.string().min(1).optional().describe('Opaque base64url cursor from a previous result'), all: switchFlag('Read every page from this cursor') }),
  mutating: false, runsIn: inCli(), timeoutMs: 300_000,
});

export const workshopSubmissionStatusContract = defineOperationContract({
  id: 'workshop.submission.status', summary: 'Read submission detail and optionally its Script Review and diff',
  input: z.strictObject({ target: targetSchema, submissionId, scriptReview: switchFlag('Include advisory Script Review'), diff: switchFlag('Include the full review diff') }),
  mutating: false, runsIn: inCli(), timeoutMs: 120_000,
});

export const workshopSubmissionApproveContract = defineOperationContract({
  id: 'workshop.submission.approve', summary: 'Plan approval; with --apply approve using the current mutation token and verify readback',
  input: z.strictObject({ target: targetSchema, submissionId, mutationToken, analysisViewToken: reviewAnalysisViewTokenFlag, note, apply: switchFlag('Approve the submission') }),
  mutating: true, runsIn: inCli(), timeoutMs: 120_000,
});

export const workshopSubmissionRejectContract = defineOperationContract({
  id: 'workshop.submission.reject', summary: 'Plan rejection; with --apply reject using the current mutation token and verify readback',
  input: z.strictObject({ target: targetSchema, submissionId, mutationToken, analysisViewToken: reviewAnalysisViewTokenFlag, reason, apply: switchFlag('Reject the submission') }),
  mutating: true, runsIn: inCli(), timeoutMs: 120_000,
});

export const workshopPublicationStatusContract = defineOperationContract({
  id: 'workshop.publication.status', summary: 'Read a Workshop release publication and its attempts',
  input: z.strictObject({ target: targetSchema, publicationId }),
  mutating: false, runsIn: inCli(), timeoutMs: 60_000,
});

export const workshopPublicationWaitContract = defineOperationContract({
  id: 'workshop.publication.wait', summary: 'Wait until a Workshop publication succeeds or fails',
  input: z.strictObject({ target: targetSchema, publicationId, timeoutSeconds: z.string().regex(/^[1-9]\d{0,2}$/u).default('300') }),
  mutating: false, runsIn: inCli(), timeoutMs: WORKSHOP_PUBLICATION_WAIT_MAX_SECONDS * 1_000 + 60_000,
});

export const workshopPublicationRetryContract = defineOperationContract({
  id: 'workshop.publication.retry',
  summary: 'Plan a publication retry; with --apply register the exact retry attempt and verify readback',
  input: z.strictObject({
    target: targetSchema,
    publicationId,
    clientRequestId: z.uuidv7().describe('Stable retry request ID; also the manual retry attempt ID'),
    apply: switchFlag('Retry the eligible publication with the same approved source and version'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 120_000,
});
