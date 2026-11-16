import { switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { defineOperationContract, inCli, inProvision } from '../../kernel/operation';
import { WORKSHOP_VALIDATION_WAIT_MS } from '../workshop/contract';
import { reviewAnalysisViewTokenFlag } from '../workshop/review-contract';

/** Character Creator operations; contracts only, so `--help` loads no Vite build graph. */
export const creatorBuildContract = defineOperationContract({
  id: 'creator.build',
  summary: 'Build the Character Creator Regex artifact bound to the target Workshop origin (local only)',
  input: z.strictObject({
    target: targetSchema,
    outDir: z.string().min(1).optional()
      .describe('Output directory, relative to the repository root (default: the run directory)'),
    skipDebug: switchFlag('Skip the local debug.html demo and its runtimes'),
  }),
  mutating: false,
  runsIn: inProvision('creator'),
  timeoutMs: 300_000,
});

/*
 * Workshop Creator release steps, called as the target's operator on the
 * existing Workshop routes. Draft commands are addressed by draft ID because
 * every authoring route is draft-keyed.
 */
const draftIdSchema = z.uuidv7().describe('Workshop draft ID');
const entryIdSchema = z.string()
  .regex(/^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u)
  .describe('Draft entry ID of the Regex entry');
const artifactSchema = z.string().min(1)
  .describe('Character Creator Regex JSON written by creator build, relative to the repository root');
const submissionIdSchema = z.uuidv7().describe('Review submission ID');
const noteSchema = z.string().min(1).max(2_000).optional().describe('Approval note');

export const CREATOR_SNAPSHOT_WAIT_MS = 180_000;

export const creatorDraftGetContract = defineOperationContract({
  id: 'creator.draft.get',
  summary: 'Read a Workshop draft: stage, revision, validation, submission, publication and optionally one entry',
  input: z.strictObject({
    target: targetSchema,
    draft: draftIdSchema,
    entryId: entryIdSchema.optional(),
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const creatorDraftUpdateContract = defineOperationContract({
  id: 'creator.draft.update',
  summary: 'Plan replacing a draft Regex entry with the local artifact; with --apply, save it and read the saved content back',
  input: z.strictObject({
    target: targetSchema,
    draft: draftIdSchema,
    entryId: entryIdSchema,
    artifact: artifactSchema,
    apply: switchFlag('Save the artifact into the draft entry'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 120_000,
});

export const creatorSubmissionStatusContract = defineOperationContract({
  id: 'creator.submission.status',
  summary: 'Read a review submission: package version, validation summary and findings, decision',
  input: z.strictObject({ target: targetSchema, submissionId: submissionIdSchema }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 60_000,
});

export const creatorSubmissionApproveContract = defineOperationContract({
  id: 'creator.submission.approve',
  summary: 'Report a submission decision; with --apply, approve it as the operator',
  input: z.strictObject({
    target: targetSchema,
    submissionId: submissionIdSchema,
    analysisViewToken: reviewAnalysisViewTokenFlag,
    note: noteSchema,
    apply: switchFlag('Approve the submission'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: 120_000,
});

export const creatorPublicationVerifyContract = defineOperationContract({
  id: 'creator.publication.verify',
  summary: 'Download a published release as the operator and verify its identity, signature and Regex content against the local artifact',
  input: z.strictObject({
    target: targetSchema,
    package: z.string().min(1).max(256).describe('Published package ID'),
    version: z.string().regex(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u).describe('Published release version'),
    artifact: artifactSchema,
  }),
  mutating: false,
  runsIn: inCli(),
  timeoutMs: 180_000,
});

export const creatorReleaseContract = defineOperationContract({
  id: 'creator.release',
  summary: 'Plan the Creator release of a built Regex artifact; with --apply, save, validate, submit, approve, wait for publication and verify the download',
  input: z.strictObject({
    target: targetSchema,
    draft: draftIdSchema,
    entryId: entryIdSchema,
    artifact: artifactSchema,
    note: noteSchema,
    apply: switchFlag('Write each remaining step on the target'),
  }),
  mutating: true,
  runsIn: inCli(),
  timeoutMs: WORKSHOP_VALIDATION_WAIT_MS + 300_000 + CREATOR_SNAPSHOT_WAIT_MS + 240_000,
});
