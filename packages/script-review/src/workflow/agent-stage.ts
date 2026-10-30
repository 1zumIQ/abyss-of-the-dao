import 'server-only';

import {
  decodeScriptReviewAgentSettings,
  type ScriptReviewAgentProvider,
  type ScriptReviewAgentSettings,
  type ScriptReviewAgentSettingsRows,
} from '@daoyuan/script-review/domain/agent-settings';
import { SCRIPT_REVIEW_TAVERN_HELPER } from '@daoyuan/script-review/domain/references';
import {
  SCRIPT_REVIEW_SNIPPET_MAX_BYTES,
  type ScriptReviewComment,
} from '@daoyuan/script-review/domain/report';

import {
  scriptReviewAgentAnswerSchema,
  scriptReviewAgentMaterials,
  scriptReviewAgentPrompt,
  scriptReviewOverallReview,
  scriptReviewProjectDocumentsRevision,
  scriptReviewSummaryBudget,
  type ScriptReviewAgentAnswer,
  type ScriptReviewAgentFile,
} from './agent-review';
import type { ScriptReviewDerivedViewStore } from './sandbox';
import { readScriptReviewSubject, type ScriptReviewSubjectReader } from './script-sources';
import { clipUtf8, resolveScriptReviewLocation } from './source-text';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  scriptReviewStageFailed as failed,
  type ScriptReviewAgentConfiguration,
  SCRIPT_REVIEW_MODEL_RETRY,
  scriptReviewModelRetryDelay,
  type ScriptReviewAgentReview,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStageResult,
  type ScriptReviewStages,
} from './stages';

/**
 * The App's Agent runtime: the operator-edited settings store, provider
 * credentials, the uploaded Tavern Helper snapshot and the attempt's Agent.
 */
export type ScriptReviewAgentRuntime = Readonly<{
  readSettings(): Promise<ScriptReviewAgentSettingsRows>;
  /** Whether the provider's credential is set: its named key secret, or the AI binding for AI Gateway. */
  credentialAvailable(provider: ScriptReviewAgentProvider): Promise<boolean>;
  /** Whether a complete snapshot of the pinned Tavern Helper revision was uploaded. */
  referencesAvailable(): Promise<boolean>;
  /** Replaces the attempt Agent's review materials and fixes the settings its review turn uses. */
  prepare(input: Readonly<{ settings: ScriptReviewAgentSettings; files: readonly ScriptReviewAgentFile[] }>): Promise<void>;
  /** Clears a failed turn's conversation, keeping the materials and settings. */
  clearTurn(): Promise<void>;
}>;

const FAILURES = {
  unconfigured: failed('AGENT_UNCONFIGURED', true, 'The review Agent has no settings'),
  credentialMissing: failed('AGENT_UNCONFIGURED', true, 'The review Agent provider credential is not set'),
  referencesUnavailable: failed(
    'AGENT_REFERENCES_UNAVAILABLE',
    true,
    'The Tavern Helper reference snapshot for the review Agent is not available',
  ),
  timeout: failed('AGENT_TIMEOUT', true, 'The review Agent ran out of time'),
  tooManyScripts: failed('AGENT_TOO_MANY_SCRIPTS', false, 'The submission has more scripts than one Agent review covers'),
  derivedViewMissing: failed('DERIVED_VIEW_MISSING', true, 'A webcrack output view is missing from the review workspace'),
} as const;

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

function locationInvalid(index: number, entryId: string): Failed {
  return failed(
    'AGENT_LOCATION_INVALID',
    true,
    `The review Agent cited code that does not exist in script ${entryId} (comment ${index + 1})`,
  );
}

/** Whether a turn ended because `step.prompt()` stopped waiting, which cancels the turn. */
function promptTimedOut(error: unknown): boolean {
  return error instanceof Error && error.name === 'ThinkPromptTimeoutError';
}

/**
 * Whether the provider failed the turn, such as a connection lost mid-reply.
 * The SDK's message is all a turn failure carries. A turn that ended without an
 * answer reached the model and may have spent its whole budget, and an answer
 * that fails its schema has its own error, so neither is run again.
 */
function turnFailedInProvider(error: unknown): boolean {
  return error instanceof Error
    && error.name === 'ThinkPromptError'
    && !error.message.startsWith('Model ended the turn without calling');
}

/**
 * The Agent review stage. It snapshots the operator's settings when the
 * analysis starts, writes the attempt's verified review materials into the
 * Agent's workspace, waits on a structured review turn, and resolves every
 * cited location in the real text to extract the snippet the report stores.
 * A turn the provider fails runs again from a clear conversation after a
 * growing delay, since a reply lost mid-stream gets no retry from the AI SDK.
 * Only the Workflow settles the attempt: a finished turn is just input.
 */
export function createScriptReviewAgentStage<Transaction>(
  options: ScriptReviewSubjectReader<Transaction> & Readonly<{
    derivedViews: Pick<ScriptReviewDerivedViewStore, 'read'>;
    runtime: ScriptReviewAgentRuntime;
  }>,
): Pick<ScriptReviewStages, 'configureAgent' | 'reviewWithAgent'> {
  const { runtime } = options;

  /** Comments of an answer with their cited code, or the first one that does not resolve. */
  async function resolveAnswer(
    input: Parameters<ScriptReviewStages['reviewWithAgent']>[0],
    answer: ScriptReviewAgentAnswer,
  ): Promise<ScriptReviewStageResult<ScriptReviewAgentReview>> {
    const subject = await readScriptReviewSubject(options, input);
    if (subject === null) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
    const originals = new Map(subject.scripts.map(({ entryId, content }) => [entryId, content]));
    const derived = new Map<string, string | null>();
    const comments: ScriptReviewComment[] = [];
    for (const [index, comment] of answer.comments.entries()) {
      let text: string | undefined;
      if (comment.view.kind === 'original') {
        text = originals.get(comment.entryId);
      } else {
        const { derivedViewId } = comment.view;
        const view = input.evidence.derivedViews.find((candidate) => (
          candidate.entryId === comment.entryId && candidate.derivedViewId === derivedViewId
        ));
        if (view === undefined) return locationInvalid(index, comment.entryId);
        const key = JSON.stringify([view.entryId, view.derivedViewId]);
        if (!derived.has(key)) derived.set(key, await options.derivedViews.read(view));
        const code = derived.get(key);
        if (code === null || code === undefined) return FAILURES.derivedViewMissing;
        text = code;
      }
      const cited = text === undefined ? null : resolveScriptReviewLocation(text, comment.location);
      if (cited === null) return locationInvalid(index, comment.entryId);
      const snippet = clipUtf8(cited, SCRIPT_REVIEW_SNIPPET_MAX_BYTES);
      comments.push({
        title: comment.title,
        riskLevel: comment.riskLevel,
        entryId: comment.entryId,
        view: comment.view,
        location: comment.location,
        snippet,
        explanation: snippet === cited ? comment.explanation : `${comment.explanation} The snippet is shortened.`,
        source: 'agent',
        evidence: comment.evidence,
      });
    }
    // Summaries follow the analysed scripts' order, whatever order the turn gave them in.
    const summaries = new Map(answer.scripts.map(({ entryId, summary }) => [entryId, summary]));
    return {
      outcome: 'succeeded',
      output: {
        overallReview: scriptReviewOverallReview({
          overview: answer.overview,
          scripts: input.scriptEntryIds.map((entryId) => ({ entryId, summary: summaries.get(entryId)! })),
        }),
        comments,
      },
    };
  }

  return Object.freeze({
    async configureAgent(): Promise<ScriptReviewAgentConfiguration> {
      const decoded = decodeScriptReviewAgentSettings(await runtime.readSettings());
      if (decoded.kind === 'unconfigured') return unavailable(FAILURES.unconfigured);
      if (decoded.kind === 'invalid') return unavailable(settingsInvalid(decoded.problems));
      const { settings } = decoded;
      if (!(await runtime.credentialAvailable(settings.provider))) return unavailable(FAILURES.credentialMissing);
      if (!(await runtime.referencesAvailable())) return unavailable(FAILURES.referencesUnavailable);
      return {
        kind: 'configured',
        settings,
        references: [
          { name: 'tavern-helper', revision: SCRIPT_REVIEW_TAVERN_HELPER.revision },
          { name: 'project-documents', revision: await scriptReviewProjectDocumentsRevision() },
        ],
      };
    },

    async reviewWithAgent(input, step) {
      const { settings, evidence, classification } = input;
      const summaryMax = scriptReviewSummaryBudget(input.scriptEntryIds);
      if (summaryMax === null) return FAILURES.tooManyScripts;

      const prepared = await step.do('prepare workspace', async () => {
        const subject = await readScriptReviewSubject(options, input);
        if (subject === null) return false;
        await runtime.prepare({
          settings,
          files: scriptReviewAgentMaterials({ attemptId: input.attemptId, subject, evidence, classification }),
        });
        return true;
      });
      if (!prepared) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };

      const prompt = {
        prompt: scriptReviewAgentPrompt(input.attemptId),
        output: scriptReviewAgentAnswerSchema({
          scriptEntryIds: input.scriptEntryIds,
          derivedViews: evidence.derivedViews,
          toolComments: evidence.comments.length,
          summaryMax,
        }),
        timeoutMinutes: settings.promptTimeoutMinutes,
      };
      let answer: ScriptReviewAgentAnswer;
      for (let retry = 0; ; retry += 1) {
        try {
          // The SDK derives a prompt's idempotency key from its name, so each turn needs its own.
          answer = await step.prompt(retry === 0 ? 'review' : `review retry ${retry}`, prompt);
          break;
        } catch (error) {
          if (promptTimedOut(error)) return FAILURES.timeout;
          // Retries used up, a turn without an answer or an answer that fails its schema.
          if (retry >= SCRIPT_REVIEW_MODEL_RETRY.limit || !turnFailedInProvider(error)) throw error;
          await step.sleep(`wait for retry ${retry + 1}`, scriptReviewModelRetryDelay(retry));
          await step.do(`clear turn before retry ${retry + 1}`, () => runtime.clearTurn());
        }
      }
      return step.do('resolve locations', () => resolveAnswer(input, answer));
    },
  });
}
