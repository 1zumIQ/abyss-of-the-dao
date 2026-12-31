import { entryIdSchema, sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  agentBypassThresholdSchema,
  scriptReviewAnalysisStageSchema,
  scriptReviewConfigurationIdSchema,
  type ScriptReviewAnalysisStage,
} from './attempt';

const ScriptReviewReportSchemaVersion = 1 as const;

/** Upper bound for one stored report body; reports beyond it are incomplete analysis. */
export const SCRIPT_REVIEW_REPORT_MAX_BYTES = 2 * 1024 * 1024;
export const SCRIPT_REVIEW_SNIPPET_MAX_BYTES = 4 * 1024;
export const SCRIPT_REVIEW_REPORT_MAX_COMMENTS = 200;
/** The upstream models one report names as having answered. */
export const SCRIPT_REVIEW_REPORT_MAX_RESOLVED_MODELS = 8;
// At least the Registry ReleaseDocument entry ceiling, so every script can be classified. It rises
// with that ceiling but never falls, because stored v1 reports must stay readable.
const SCRIPT_REVIEW_MAX_CLASSIFIED_SCRIPTS = 4_608;
const BYPASS_SCORE_TOLERANCE = 1e-9;
// Only webcrack and its derived scan may be skipped as not useful, and
// classification when a script exceeds its budget and the Agent classifies
// instead; the Agent stage is not applicable exactly when a recorded bypass skipped it.
const OPTIONAL_STAGES: ReadonlySet<ScriptReviewAnalysisStage> = new Set<ScriptReviewAnalysisStage>([
  'deobfuscation',
  'derived_scan',
  'classification',
  'agent_review',
]);

const utf8 = new TextEncoder();
const shortTextSchema = z.string().min(1).max(500);
const revisionSchema = z.string().min(1).max(128);
const probabilitySchema = z.number().min(0).max(1);

/** A stage's own note on its recorded outcome. */
export const scriptReviewStageDetailSchema = shortTextSchema;

const stageOutcomeSchemaV1 = z.object({
  outcome: z.enum(['succeeded', 'failed', 'not_applicable', 'not_attempted']),
  detail: scriptReviewStageDetailSchema.optional(),
});

const configurationSchemaV1 = z.object({
  reviewConfigurationId: scriptReviewConfigurationIdSchema,
  agentBypassThreshold: agentBypassThresholdSchema,
  tools: z.array(z.object({
    name: z.enum(['js-x-ray', 'webcrack']),
    version: revisionSchema,
  })).max(8),
  models: z.array(z.object({
    role: z.enum(['classification', 'agent']),
    id: z.string().min(1).max(200),
    /**
     * The upstream models the provider reported answering, when that differs
     * from what `id` names, as a relay's alias does. An optional same-version
     * addition: a report without it records none, and an earlier reader drops it.
     */
    resolvedIds: z.array(z.string().min(1).max(200)).min(1).max(SCRIPT_REVIEW_REPORT_MAX_RESOLVED_MODELS).optional(),
  })).max(4),
  references: z.array(z.object({
    name: z.enum(['tavern-helper', 'project-documents']),
    revision: revisionSchema,
  })).max(4),
});

/**
 * The strongest classified risk across every script. A reduce, unlike a
 * spread, stays within engine argument limits for the largest classification.
 */
export function scriptReviewStrongestRisk(
  scripts: readonly Readonly<{ risks: readonly Readonly<{ probability: number }>[] }>[],
): number {
  return scripts.reduce((strongest, { risks }) => risks.reduce(
    (scriptStrongest, { probability }) => Math.max(scriptStrongest, probability),
    strongest,
  ), Number.NEGATIVE_INFINITY);
}

export const scriptReviewClassificationSchema = z.object({
  questionSetId: scriptReviewConfigurationIdSchema,
  scripts: z.array(z.object({
    entryId: entryIdSchema,
    risks: z.array(z.object({
      questionId: z.string().min(1).max(64),
      probability: probabilitySchema,
    })).min(1).max(32),
  })).min(1).max(SCRIPT_REVIEW_MAX_CLASSIFIED_SCRIPTS),
  /** `1 - max(riskProbabilities)` across every script: a routing score, not a safety probability. */
  bypassScore: probabilitySchema,
}).superRefine(({ scripts, bypassScore }, context) => {
  if (Math.abs(bypassScore - (1 - scriptReviewStrongestRisk(scripts))) > BYPASS_SCORE_TOLERANCE) {
    context.addIssue({
      code: 'custom',
      path: ['bypassScore'],
      message: 'Bypass score must be derived from the strongest classified risk',
    });
  }
});

const agentOutcomeSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ran') }),
  /** Records the classified score and effective threshold the routing decision used. */
  z.object({
    kind: z.literal('bypassed'),
    bypassScore: probabilitySchema,
    threshold: agentBypassThresholdSchema,
    reason: shortTextSchema,
  }),
  z.object({ kind: z.literal('not_run'), reason: shortTextSchema }),
]);

const sourceLocationSchemaV1 = z.object({
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
}).refine(
  ({ startLine, startColumn, endLine, endColumn }) =>
    endLine > startLine || (endLine === startLine && endColumn >= startColumn),
  { message: 'A source location cannot end before it starts' },
);

/** Names one webcrack output view of a script, distinct from its original source. */
export const scriptReviewDerivedViewIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u);

export const scriptReviewCommentSchema = z.object({
  title: z.string().min(1).max(200),
  riskLevel: z.enum(['high', 'medium', 'low']),
  entryId: entryIdSchema,
  view: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('original') }),
    z.object({
      kind: z.literal('derived'),
      derivedViewId: scriptReviewDerivedViewIdSchema,
    }),
  ]),
  location: sourceLocationSchemaV1,
  /** Stored with the report so the comment stays readable after derived files expire. */
  snippet: z.string().min(1).refine(
    (snippet) => utf8.encode(snippet).byteLength <= SCRIPT_REVIEW_SNIPPET_MAX_BYTES,
    { message: 'Snippet exceeds its stored byte limit' },
  ),
  explanation: z.string().min(1).max(4_000),
  source: z.enum(['js-x-ray', 'agent']),
  evidence: z.enum(['demonstrated', 'hypothesis']),
});

/** Every comment risk level, strongest first. */
export const SCRIPT_REVIEW_RISK_LEVELS = scriptReviewCommentSchema.shape.riskLevel.options;

export const SCRIPT_REVIEW_OVERALL_REVIEW_MAX_LENGTH = 20_000;
/** The Agent's overall review: the scripts' purposes, behavior, effects and conclusions. */
export const scriptReviewOverallReviewSchema = z.string().min(1).max(SCRIPT_REVIEW_OVERALL_REVIEW_MAX_LENGTH);

type StageOutcome = Readonly<{ outcome: z.infer<typeof stageOutcomeSchemaV1>['outcome'] }>;

/** Whether a stage's checks did not run to an end, which keeps the analysis incomplete. */
export function scriptReviewStageIncomplete({ outcome }: StageOutcome): boolean {
  return outcome === 'failed' || outcome === 'not_attempted';
}

/**
 * Whether every applicable stage before the Agent succeeded, which a bypass
 * requires; webcrack skipped as not useful, or classification left to the
 * Agent, still counts as complete.
 */
export function scriptReviewPreAgentAnalysisComplete(
  stages: Readonly<Record<Exclude<ScriptReviewAnalysisStage, 'agent_review'>, StageOutcome>>,
): boolean {
  return scriptReviewAnalysisStageSchema.options
    .every((stage) => stage === 'agent_review' || !scriptReviewStageIncomplete(stages[stage]));
}

/**
 * One formal report per analysis attempt, bound to the submitted bytes it
 * reviewed. Every required stage is recorded; a bypass is recorded, never
 * shown as Agent review.
 */
export const scriptReviewReportDataSchemaV1 = z.object({
  attemptId: z.uuidv7(),
  submissionId: z.uuidv7(),
  snapshotHash: sha256Schema,
  stages: z.record(scriptReviewAnalysisStageSchema, stageOutcomeSchemaV1),
  configuration: configurationSchemaV1,
  classification: scriptReviewClassificationSchema.nullable(),
  agent: agentOutcomeSchemaV1,
  overallReview: scriptReviewOverallReviewSchema.nullable(),
  comments: z.array(scriptReviewCommentSchema).max(SCRIPT_REVIEW_REPORT_MAX_COMMENTS),
}).superRefine((report, context) => {
  const issue = (path: string, message: string) => {
    context.addIssue({ code: 'custom', path: [path], message });
  };
  const { stages, agent } = report;
  for (const stage of scriptReviewAnalysisStageSchema.options) {
    if (stages[stage].outcome === 'not_applicable' && !OPTIONAL_STAGES.has(stage)) {
      issue('stages', `The ${stage} stage always applies`);
    }
  }
  if ((stages.deobfuscation.outcome === 'succeeded') === (
    stages.derived_scan.outcome === 'not_applicable'
  )) {
    issue('stages', 'The derived scan applies exactly when deobfuscation produced output');
  }
  if ((stages.classification.outcome === 'succeeded') !== (report.classification !== null)) {
    issue('classification', 'Classifications are present exactly when classification succeeded');
  }
  const agentStageMatches = agent.kind === 'ran'
    ? stages.agent_review.outcome === 'succeeded'
    : agent.kind === 'bypassed'
      ? stages.agent_review.outcome === 'not_applicable'
      : scriptReviewStageIncomplete(stages.agent_review);
  if (!agentStageMatches) issue('agent', 'Agent outcome must match the recorded agent_review stage');
  if (agent.kind === 'bypassed') {
    if (
      !scriptReviewPreAgentAnalysisComplete(stages)
      || report.classification === null
      || agent.bypassScore !== report.classification.bypassScore
      || agent.threshold !== report.configuration.agentBypassThreshold
      || !(agent.bypassScore > agent.threshold)
    ) {
      issue('agent', 'A bypass requires complete pre-Agent analysis and a score above the threshold');
    }
  }
  if ((agent.kind === 'ran') !== (report.overallReview !== null)) {
    issue('overallReview', 'Only a completed Agent review supplies the overall review');
  }
  if (agent.kind !== 'ran' && report.comments.some(({ source }) => source === 'agent')) {
    issue('comments', 'Agent comments require a completed Agent review');
  }
});

export const scriptReviewReportCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ScriptReviewReportSchemaVersion,
  dataSchema: scriptReviewReportDataSchemaV1,
});

export type ScriptReviewReportDataV1 = z.infer<typeof scriptReviewReportDataSchemaV1>;
export type ScriptReviewClassification = z.infer<typeof scriptReviewClassificationSchema>;
export type ScriptReviewComment = z.infer<typeof scriptReviewCommentSchema>;

/**
 * Why the analysis routed to the Agent or bypassed it, from the recorded facts
 * alone. A bypass keeps its recorded reason; the Agent runs when no
 * classification exists, an earlier stage is incomplete, or the bypass score
 * does not exceed the threshold, in that order. `null` when the precheck
 * failed, so no routing took place.
 */
export type ScriptReviewAgentRouting =
  | Readonly<Extract<ScriptReviewReportDataV1['agent'], { kind: 'bypassed' }>>
  | Readonly<{ kind: 'unclassified'; threshold: number }>
  | Readonly<{ kind: 'pre_agent_incomplete' | 'score_within_threshold'; bypassScore: number; threshold: number }>;

export function scriptReviewAgentRouting(
  report: Pick<ScriptReviewReportDataV1, 'stages' | 'configuration' | 'classification' | 'agent'>,
): ScriptReviewAgentRouting | null {
  const { stages, agent, classification } = report;
  const threshold = report.configuration.agentBypassThreshold;
  if (agent.kind === 'bypassed') {
    return { kind: 'bypassed', bypassScore: agent.bypassScore, threshold: agent.threshold, reason: agent.reason };
  }
  if (stages.precheck.outcome !== 'succeeded') return null;
  if (classification === null) return { kind: 'unclassified', threshold };
  return {
    kind: scriptReviewPreAgentAnalysisComplete(stages) ? 'score_within_threshold' : 'pre_agent_incomplete',
    bypassScore: classification.bypassScore,
    threshold,
  };
}

/** `completed` means every applicable stage finished, not that the scripts are proven safe. */
export function scriptReviewReportIsComplete(report: ScriptReviewReportDataV1): boolean {
  return !Object.values(report.stages).some(scriptReviewStageIncomplete);
}
