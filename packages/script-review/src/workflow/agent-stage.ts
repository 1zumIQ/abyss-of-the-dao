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
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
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
import { durableStep } from './durable-step';
import type { ScriptReviewDerivedViewStore } from './sandbox';
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
import {
  SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE,
  SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID,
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

/**
 * The recorded outcome of the workspace step when the subject cannot be
 * read: a replay of an earlier attempt reads `source_unavailable`, and a
 * script replacement that cannot be evaluated records its own reason.
 */
const PREPARE_SOURCE_FAILURES: ReadonlyMap<string, 'replacement_original_unavailable' | 'replacement_patch_invalid'> = new Map([
  [SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE.code, 'replacement_original_unavailable'],
  [SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID.code, 'replacement_patch_invalid'],
]);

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

  function readCitedOriginals(
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    comments: ScriptReviewAgentAnswer['comments'],
  ) {
    return Effect.map(readScriptReviewSubject(options, input), (read) => {
      if (!read.ok) return read;
      const subject = read.value;
      const cited = new Set(comments.filter(comment => comment.view.kind === 'original').map(comment => comment.entryId));
      return { ok: true, value: new Map(subject.scripts.filter(script => cited.has(script.entryId)).map(script => [script.entryId, script.content])) } as const;
    });
  }

  /** Whether the answer passes, with its comments' cited code: problems go back to the Agent, other failures stand. */
  const gateAnswer = Effect.fn('script-review.agent.gate-answer')(function* (
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    answer: ScriptReviewAgentAnswer,
  ): Effect.fn.Return<AgentAnswerVerdict<ScriptReviewStageResult<ScriptReviewAgentReview>>, unknown> {
    const cited = yield* readCitedOriginals(input, answer.comments);
    if (!cited.ok) return { accepted: { outcome: 'failed', failure: cited.failure } };
    const originals = cited.value;
    const readView: ScriptReviewAgentViewReader = (entryId, view) => runPromise(Effect.gen(function* () {
      if (view.kind === 'original') {
        const text = originals.get(entryId);
        originals.delete(entryId);
        return text ?? null;
      }
      const known = input.evidence.derivedViews.find(candidate => (
        candidate.entryId === entryId && candidate.derivedViewId === view.derivedViewId
      ));
      if (known === undefined) return null;
      const text = yield* portStep(() => options.derivedViews.read(known));
      if (text === null) return yield* Effect.fail(new MissingDerivedViewError());
      return text;
    }));
    const result = yield* resolveScriptReviewAgentComments(answer.comments, readView).pipe(
      // A derived view gone from the workspace fails the stage as missing below.
      Effect.catchIf((error) => error instanceof MissingDerivedViewError, () => Effect.succeed(null)),
    );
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
  });

  /** A conversation that ended without an answer: a timeout or a spent budget fails the stage, anything else stands. */
  function conversationFailure(
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    error: unknown,
  ): Effect.Effect<Failed, unknown> {
    if (agentPromptTimedOut(error)) return Effect.succeed(FAILURES.timeout);
    if (!agentBudgetExhausted(error)) return Effect.fail(error);
    if (error.exhaustion !== 'unreadable') return Effect.succeed(FAILURES.budgetExhausted);
    // A record that does not decode is treated as spent; it should never happen, so it is reported.
    return Effect.sync(() => {
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'workflow',
        subsystem: 'script_review',
        operation: 'run_script_review_analysis',
        actionId: input.attemptId,
        workItemId: input.submissionId,
        errorProjection: { ...projectWorkshopError(error), phase: 'conversation_budget' },
      });
      return FAILURES.budgetUnreadable;
    });
  }

  return Object.freeze({
    configureAgent(): Promise<ScriptReviewAgentConfiguration> {
      return runPromise(Effect.gen(function* (): Effect.fn.Return<ScriptReviewAgentConfiguration, unknown> {
        const decoded = scriptReviewAgentSettingsPolicy.decode(yield* portStep(() => runtime.readSettings()));
        if (decoded.kind === 'unconfigured') return unavailable(FAILURES.unconfigured);
        if (decoded.kind === 'invalid') return unavailable(settingsInvalid(decoded.problems));
        const { settings } = decoded;
        if (!(yield* portStep(() => runtime.credentialAvailable(settings.provider)))) return unavailable(FAILURES.credentialMissing);
        const manifest = yield* portStep(() => runtime.readSdkManifest(settings.sdkRevision));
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
      }));
    },

    reviewWithAgent(input, step) {
      return runPromise(Effect.gen(function* () {
        const { settings, evidence, classification } = input;
        const summaryMax = scriptReviewSummaryBudget(input.scriptEntryIds);
        if (summaryMax === null) return FAILURES.tooManyScripts;

        const answerContext: ScriptReviewAgentAnswerContext = {
          scriptEntryIds: input.scriptEntryIds,
          derivedViews: evidence.derivedViews,
          toolComments: evidence.comments.length,
          summaryMax,
        };
        const prepared = yield* durableStep(step, 'prepare workspace', Effect.gen(function* () {
          const read = yield* readScriptReviewSubject(options, input);
          if (!read.ok) return PREPARE_SOURCE_FAILURES.get(read.failure.code) ?? 'source_unavailable';
          const subject = read.value;
          const classifies = input.stages.classification.outcome === 'not_applicable';
          const sandboxed = yield* portStep(() => runtime.prepare({
            settings,
            answerContext,
            files: scriptReviewAgentMaterials({ attemptId: input.attemptId, subject, evidence, classification, stages: input.stages, classifies }),
            classifies,
          }));
          return sandboxed ? 'prepared' as const : 'sandbox_unavailable' as const;
        }));
        if (prepared === 'source_unavailable') return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE } as const;
        if (prepared === 'replacement_original_unavailable') {
          return { outcome: 'failed', failure: SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE } as const;
        }
        if (prepared === 'replacement_patch_invalid') return { outcome: 'failed', failure: SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID } as const;
        if (prepared === 'sandbox_unavailable') return FAILURES.sandboxUnavailable;

        const conversation = yield* Effect.result(portStep((signal) => runAgentConversation(step, {
          name: 'review',
          prompt: scriptReviewAgentPrompt(input.attemptId),
          output: scriptReviewAgentAnswerSchema(answerContext),
          timeoutMinutes: settings.promptTimeoutMinutes,
          gate: (answer) => runPromise(gateAnswer(input, answer), { signal }),
          clearConversation: () => runtime.clearTurn(),
          readBudget: () => runtime.readConversationBudget(),
        })));
        if (Result.isFailure(conversation)) return yield* conversationFailure(input, conversation.failure);
        const reviewed = conversation.success;
        if (reviewed.outcome !== 'succeeded') return reviewed;
        // The settings name an alias at most; the report also records the
        // models that answered. They annotate an accepted review, so a failed
        // read keeps the review without them rather than failing the stage.
        const usage = yield* portStep(() => step.do('read model usage', () => runtime.readModelUsage())).pipe(
          Effect.catch((error) => Effect.sync(() => {
            reportWorkshopFailure(error, {
              level: 'warning',
              boundary: 'workflow',
              subsystem: 'script_review',
              operation: 'run_script_review_analysis',
              actionId: input.attemptId,
              workItemId: input.submissionId,
              errorProjection: { ...projectWorkshopError(error), phase: 'model_usage' },
            });
            return null;
          })),
        );
        if (usage === null) return reviewed;
        return { ...reviewed, output: { ...reviewed.output, resolvedModels: [...usage.models] } };
      }));
    },
  });
}
