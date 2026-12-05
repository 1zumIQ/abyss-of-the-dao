import 'server-only';

import {
  agentBudgetExhausted,
  agentPromptTimedOut,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationBudget,
} from '@daoyuan/agent-runtime/conversation';
import type { AgentProvider, AgentSettingsRows } from '@daoyuan/agent-runtime/settings';
import type { AgentModelUsage } from '@daoyuan/agent-runtime/usage';
import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';
import type { ScriptReviewSdkManifestV1 } from '@daoyuan/script-review/domain/references';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  scriptReviewAgentAnswerSchema,
  scriptReviewAgentLocationProblemLines,
  resolveScriptReviewAgentComments,
  scriptReviewAgentMaterials,
  scriptReviewAgentPrompt,
  scriptReviewOverallReview,
  scriptReviewSummaryBudget,
  type ScriptReviewAgentAnswer,
  type ScriptReviewAgentAnswerContext,
  type ScriptReviewAgentPreparation,
  type ScriptReviewAgentViewReader,
} from './agent-review';
import type { ScriptReviewDerivedViewStore } from './sandbox';
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  scriptReviewStageFailed as failed,
  type ScriptReviewAgentConfiguration,
  type ScriptReviewAgentReview,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStageResult,
  type ScriptReviewStages,
} from './stages';

/**
 * The App's Agent runtime: the operator-edited settings store, provider
 * credentials, the published review SDK and the attempt's Agent.
 */
export type ScriptReviewAgentRuntime = Readonly<{
  readSettings(): Promise<AgentSettingsRows>;
  /** Whether the provider's credential is set: its named key secret, or the AI binding for AI Gateway. */
  credentialAvailable(provider: AgentProvider): Promise<boolean>;
  /** The manifest of a complete publication of that SDK commit under this Worker's contract, or `null`. */
  readSdkManifest(revision: string): Promise<ScriptReviewSdkManifestV1 | null>;
  /**
   * Replaces the attempt Agent's review materials, fixes the settings and SDK
   * instructions its review turn uses and prepares its sandbox. `false` when
   * this environment runs no containers. Other failures throw, so the step retries.
   */
  prepare(input: ScriptReviewAgentPreparation): Promise<boolean>;
  /** Clears a failed turn's conversation, keeping the materials and settings. */
  clearTurn(): Promise<void>;
  /** What the attempt Agent's model requests spent, with the upstream models that answered. */
  readModelUsage(): Promise<AgentModelUsage>;
  /** The review conversation's cumulative step budget and what it spent; `null` for an Agent prepared without one. */
  readConversationBudget(): Promise<AgentConversationBudget | null>;
}>;

const FAILURES = {
  unconfigured: failed('AGENT_UNCONFIGURED', true, 'The review Agent has no settings'),
  credentialMissing: failed('AGENT_UNCONFIGURED', true, 'The review Agent provider credential is not set'),
  referencesUnavailable: failed(
    'AGENT_REFERENCES_UNAVAILABLE',
    true,
    'The review SDK commit the Agent settings name is not published for this Workshop version',
  ),
  sandboxUnavailable: failed('SANDBOX_UNAVAILABLE', true, 'The review Agent has no sandbox in this environment'),
  timeout: failed('AGENT_TIMEOUT', true, 'The review Agent ran out of time'),
  budgetExhausted: failed(
    'AGENT_BUDGET_EXHAUSTED',
    true,
    'The review Agent spent its model step or token budget before its answer passed',
  ),
  budgetUnreadable: failed(
    'AGENT_BUDGET_EXHAUSTED',
    true,
    'The review Agent could not read its budget record, so no further round was sent',
  ),
  tooManyScripts: failed('AGENT_TOO_MANY_SCRIPTS', false, 'The submission has more scripts than one Agent review covers'),
  derivedViewMissing: failed('DERIVED_VIEW_MISSING', true, 'A webcrack output view is missing from the review workspace'),
} as const;

/** A view promised by the workspace is gone. The Agent cannot correct its citation. */
class MissingDerivedViewError extends Error {}

function unavailable({ failure }: Failed): ScriptReviewAgentConfiguration {
  return { kind: 'unavailable', failure };
}

function settingsInvalid(problems: readonly string[]): Failed {
  const columns = problems.join(', ');
  return failed(
    'AGENT_SETTINGS_INVALID',
    true,
    `The review Agent settings are invalid: ${columns.length > 400 ? `${columns.slice(0, 400)}…` : columns}`,
  );
}

function locationInvalid(comment: number, entryId: string): Failed {
  return failed(
    'AGENT_LOCATION_INVALID',
    true,
    `The review Agent cited code that does not exist in script ${entryId} (comment ${comment})`,
  );
}

/**
 * The Agent review stage. It snapshots the operator's settings when the
 * analysis starts, writes the attempt's verified review materials into the
 * Agent's workspace, holds one gated conversation, and resolves every cited
 * location in the real text to extract the snippet the report stores.
 * Only the Workflow settles the attempt: a finished turn is just input.
 */
export function createScriptReviewAgentStage<Transaction>(
  options: ScriptReviewSubjectReader<Transaction> & Readonly<{
    derivedViews: Pick<ScriptReviewDerivedViewStore, 'read'>;
    runtime: ScriptReviewAgentRuntime;
  }>,
): Pick<ScriptReviewStages, 'configureAgent' | 'reviewWithAgent'> {
  const { runtime } = options;

  async function readCitedOriginals(
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    comments: ScriptReviewAgentAnswer['comments'],
  ) {
    const subject = await readScriptReviewSubject(options, input);
    if (subject === null) return null;
    const cited = new Set(comments.filter(comment => comment.view.kind === 'original').map(comment => comment.entryId));
    return new Map(subject.scripts.filter(script => cited.has(script.entryId)).map(script => [script.entryId, script.content]));
  }

  /** Whether the answer passes, with its comments' cited code: problems go back to the Agent, other failures stand. */
  async function gateAnswer(
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    answer: ScriptReviewAgentAnswer,
  ): Promise<AgentAnswerVerdict<ScriptReviewStageResult<ScriptReviewAgentReview>>> {
    const originals = await readCitedOriginals(input, answer.comments);
    if (originals === null) return { accepted: { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE } };
    const readView: ScriptReviewAgentViewReader = async (entryId, view) => {
      if (view.kind === 'original') {
        const text = originals.get(entryId);
        originals.delete(entryId);
        return text ?? null;
      }
      const known = input.evidence.derivedViews.find(candidate => (
        candidate.entryId === entryId && candidate.derivedViewId === view.derivedViewId
      ));
      if (known === undefined) return null;
      const text = await options.derivedViews.read(known);
      if (text === null) throw new MissingDerivedViewError();
      return text;
    };
    const result = await resolveScriptReviewAgentComments(answer.comments, readView).catch((error: unknown) => {
      if (error instanceof MissingDerivedViewError) return null;
      throw error;
    });
    if (result === null) return { accepted: FAILURES.derivedViewMissing };
    const { comments, problems } = result;
    const [first] = problems;
    if (first !== undefined) {
      return {
        returned: scriptReviewAgentLocationProblemLines(problems),
        failure: locationInvalid(first.comment, first.entryId),
      };
    }
    // Summaries follow the analysed scripts' order, whatever order the turn gave them in.
    const summaries = new Map(answer.scripts.map(({ entryId, summary }) => [entryId, summary]));
    return {
      accepted: {
        outcome: 'succeeded',
        output: {
          overallReview: scriptReviewOverallReview({
            overview: answer.overview,
            scripts: input.scriptEntryIds.map((entryId) => ({ entryId, summary: summaries.get(entryId)! })),
          }),
          comments,
        },
      },
    };
  }

  return Object.freeze({
    async configureAgent(): Promise<ScriptReviewAgentConfiguration> {
      const decoded = scriptReviewAgentSettingsPolicy.decode(await runtime.readSettings());
      if (decoded.kind === 'unconfigured') return unavailable(FAILURES.unconfigured);
      if (decoded.kind === 'invalid') return unavailable(settingsInvalid(decoded.problems));
      const { settings } = decoded;
      if (!(await runtime.credentialAvailable(settings.provider))) return unavailable(FAILURES.credentialMissing);
      const manifest = await runtime.readSdkManifest(settings.sdkRevision);
      if (manifest === null) return unavailable(FAILURES.referencesUnavailable);
      return {
        kind: 'configured',
        settings,
        references: [
          { name: 'tavern-helper', revision: manifest.tavernHelper.revision },
          // The commit fixes the instructions and project documents, which this name has always covered.
          { name: 'project-documents', revision: settings.sdkRevision },
        ],
      };
    },

    async reviewWithAgent(input, step) {
      const { settings, evidence, classification } = input;
      const summaryMax = scriptReviewSummaryBudget(input.scriptEntryIds);
      if (summaryMax === null) return FAILURES.tooManyScripts;

      const answerContext: ScriptReviewAgentAnswerContext = {
        scriptEntryIds: input.scriptEntryIds,
        derivedViews: evidence.derivedViews,
        toolComments: evidence.comments.length,
        summaryMax,
      };
      const prepared = await step.do('prepare workspace', async () => {
        const subject = await readScriptReviewSubject(options, input);
        if (subject === null) return 'source_unavailable';
        const classifies = input.stages.classification.outcome === 'not_applicable';
        const sandboxed = await runtime.prepare({
          settings,
          answerContext,
          files: scriptReviewAgentMaterials({ attemptId: input.attemptId, subject, evidence, classification, stages: input.stages, classifies }),
          classifies,
        });
        return sandboxed ? 'prepared' : 'sandbox_unavailable';
      });
      if (prepared === 'source_unavailable') return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
      if (prepared === 'sandbox_unavailable') return FAILURES.sandboxUnavailable;

      try {
        const reviewed = await runAgentConversation(step, {
          name: 'review',
          prompt: scriptReviewAgentPrompt(input.attemptId),
          output: scriptReviewAgentAnswerSchema(answerContext),
          timeoutMinutes: settings.promptTimeoutMinutes,
          gate: (answer) => gateAnswer(input, answer),
          clearConversation: () => runtime.clearTurn(),
          readBudget: () => runtime.readConversationBudget(),
        });
        if (reviewed.outcome !== 'succeeded') return reviewed;
        // The settings name an alias at most; the report also records the
        // models that answered. They annotate an accepted review, so a failed
        // read keeps the review without them rather than failing the stage.
        const usage = await step.do('read model usage', async () => runtime.readModelUsage())
          .catch((error: unknown) => {
            reportWorkshopFailure(error, {
              level: 'warning',
              boundary: 'workflow',
              subsystem: 'script_review',
              operation: 'run_script_review_analysis',
              actionId: input.attemptId,
              workItemId: input.submissionId,
              errorProjection: { kind: 'ScriptReviewAnalysisError', phase: 'model_usage' },
            });
            return null;
          });
        if (usage === null) return reviewed;
        return { ...reviewed, output: { ...reviewed.output, resolvedModels: [...usage.models] } };
      } catch (error) {
        if (agentPromptTimedOut(error)) return FAILURES.timeout;
        if (!agentBudgetExhausted(error)) throw error;
        if (error.exhaustion !== 'unreadable') return FAILURES.budgetExhausted;
        // A record that does not decode is treated as spent; it should never happen, so it is reported.
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'workflow',
          subsystem: 'script_review',
          operation: 'run_script_review_analysis',
          actionId: input.attemptId,
          workItemId: input.submissionId,
          errorProjection: { kind: 'ScriptReviewAnalysisError', phase: 'conversation_budget' },
        });
        return FAILURES.budgetUnreadable;
      }
    },
  });
}
