import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

const ScriptReviewFailureSchemaVersion = 1 as const;
const ScriptReviewWorkflowInputSchemaVersion = 1 as const;

export const scriptReviewAttemptStatusSchema = z.enum(['pending', 'running', 'completed', 'failed']);

export type ScriptReviewAttemptStatus = z.infer<typeof scriptReviewAttemptStatusSchema>;
export type ScriptReviewAttemptReason = 'initial' | 'retry';

/** The existing Cloudflare Workflow identity of an attempt. */
export function scriptReviewWorkflowRunId(attemptId: string): string {
  return `script-review-${attemptId}`;
}

/**
 * How long an attempt may stay unsettled after it started (or, unstarted, after
 * it was admitted) before recovery settles it as abandoned. Every Workflow step
 * is bounded by its retry policy and timeout, so the longest run is ≈ 14 h: the
 * stages take ≈ 4.3 h, and the Agent review ≈ 9.4 h for at most 4 prompts (two
 * answer returns and one restart) of up to 30 minutes, each with its
 * default-policy submit step, plus 3 answer checks and 1 clear under the stage
 * policy. The deadline is more than three times it. Past this, the run cannot
 * still be working.
 */
export const SCRIPT_REVIEW_EXECUTION_DEADLINE_MS = 48 * 60 * 60 * 1_000;

/** A settled status is final; a pending or running attempt has not finished analysis. */
export function scriptReviewAttemptSettled(
  status: ScriptReviewAttemptStatus,
): status is Extract<ScriptReviewAttemptStatus, 'completed' | 'failed'> {
  return status === 'completed' || status === 'failed';
}

/** The first-version review configuration: every new attempt records it, and analysis runs only it. */
export const SCRIPT_REVIEW_CONFIGURATION_ID = 'script-review-v1';
/** No classified score exceeds `1`, so every first-version attempt runs the Agent. */
export const SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD = 1;

/** Identifies the review/model/question configuration fixed at admission. */
export const scriptReviewConfigurationIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9][a-z0-9._-]*$/u);

/** Routing threshold in `[0, 1]`; the Agent is bypassed only by a strictly greater score. */
export const agentBypassThresholdSchema = z.number().min(0).max(1);

/** Required analysis stages, in dependency order, recorded in every formal report. */
export const scriptReviewAnalysisStageSchema = z.enum([
  'precheck',
  'original_scan',
  'deobfuscation',
  'derived_scan',
  'classification',
  'agent_review',
]);

/** The Sandbox tool stages, which an administrator may bypass for a retry. */
export const scriptReviewToolStageSchema = scriptReviewAnalysisStageSchema.extract([
  'original_scan',
  'deobfuscation',
  'derived_scan',
]);

/** Every tool stage in the canonical order that bypassed stages are recorded in. */
export const SCRIPT_REVIEW_TOOL_STAGES = scriptReviewToolStageSchema.options;

/**
 * The tool stages a retry skips, each once and in canonical order; an empty
 * list is a plain retry.
 */
export const scriptReviewBypassedStagesSchema = z.array(scriptReviewToolStageSchema)
  .max(SCRIPT_REVIEW_TOOL_STAGES.length)
  .refine(
    (stages) => stages.every((stage, index) => index === 0
      || SCRIPT_REVIEW_TOOL_STAGES.indexOf(stages[index - 1]!) < SCRIPT_REVIEW_TOOL_STAGES.indexOf(stage)),
    { message: 'Bypassed tool stages must be distinct and in canonical order' },
  );

/** A failure may also stop before analysis (dispatch) or while saving the report. */
const scriptReviewFailureStageSchema = z.enum([
  ...scriptReviewAnalysisStageSchema.options,
  'report',
  'dispatch',
]);

export const scriptReviewFailureDataSchemaV1 = z.object({
  code: z.string().max(96).regex(/^SCRIPT_REVIEW_[A-Z0-9_]+$/u),
  stage: scriptReviewFailureStageSchema,
  retryable: z.boolean(),
  safeMessage: z.string().min(1).max(500),
});

export const scriptReviewFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewFailureSchemaVersion,
  dataSchema: scriptReviewFailureDataSchemaV1,
});

/** The code of a stage that kept failing, or whose result was unusable, which any stage can record. */
export function scriptReviewStageFailureCode(
  stage: ScriptReviewAnalysisStage,
  kind: 'FAILED' | 'OUTPUT_INVALID',
): string {
  return `SCRIPT_REVIEW_${stage.toUpperCase()}_${kind}`;
}

/** A failure an analysis stage reports about itself; settlement records its stage. */
export const scriptReviewStageFailureSchema = scriptReviewFailureDataSchemaV1.omit({ stage: true });

/** Durable analysis Workflow input; every other fact is read from the attempt it names. */
export const scriptReviewWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewWorkflowInputSchemaVersion,
  dataSchema: z.object({ attemptId: z.uuidv7() }),
});

export type ScriptReviewAnalysisStage = z.infer<typeof scriptReviewAnalysisStageSchema>;
export type ScriptReviewToolStage = z.infer<typeof scriptReviewToolStageSchema>;
export type ScriptReviewFailureDataV1 = z.infer<typeof scriptReviewFailureDataSchemaV1>;
