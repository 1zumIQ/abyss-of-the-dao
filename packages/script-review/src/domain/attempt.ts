import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const ScriptReviewFailureSchemaVersion = 1 as const;
const ScriptReviewWorkflowInputSchemaVersion = 1 as const;

export type ScriptReviewAttemptStatus = 'pending' | 'running' | 'completed' | 'failed';
export type ScriptReviewAttemptReason = 'initial' | 'retry';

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

/** A failure may also stop before analysis (dispatch) or while saving the report. */
const scriptReviewFailureStageSchema = z.enum([
  ...scriptReviewAnalysisStageSchema.options,
  'report',
  'dispatch',
]);

const scriptReviewFailureDataSchemaV1 = z.object({
  code: z.string().max(96).regex(/^SCRIPT_REVIEW_[A-Z0-9_]+$/u),
  stage: scriptReviewFailureStageSchema,
  retryable: z.boolean(),
  safeMessage: z.string().min(1).max(500),
});

export const scriptReviewFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewFailureSchemaVersion,
  dataSchema: scriptReviewFailureDataSchemaV1,
});

/** A failure an analysis stage reports about itself; settlement records its stage. */
export const scriptReviewStageFailureSchema = scriptReviewFailureDataSchemaV1.omit({ stage: true });

/** Durable analysis Workflow input; every other fact is read from the attempt it names. */
export const scriptReviewWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewWorkflowInputSchemaVersion,
  dataSchema: z.object({ attemptId: z.uuidv7() }),
});

export type ScriptReviewAnalysisStage = z.infer<typeof scriptReviewAnalysisStageSchema>;
export type ScriptReviewFailureDataV1 = z.infer<typeof scriptReviewFailureDataSchemaV1>;
