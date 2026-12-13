import 'server-only';

import { tool } from 'ai';
import { z } from 'zod';

import { AttemptAgent, type AttemptAgentDelivery } from '@daoyuan/agent-runtime/attempt-agent';
import type { AgentModelEnv } from '@daoyuan/agent-runtime/model-access';
import { readAgentSdkManifest } from '@daoyuan/agent-runtime/published-sdk';
import { AGENT_COMMAND_TOOL } from '@daoyuan/agent-runtime/sandbox';
import type { AgentSettings } from '@daoyuan/agent-runtime/settings';
import { AGENT_TRUSTED_ROOT } from '@daoyuan/agent-runtime/workspace';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationUsage,
  type WikiGenerationWorkflowInput,
  type WikiSummaryAgentPreparation,
} from './generation';
import { parseWikiReferenceIndex } from './references';
import { WIKI_SDK_REFERENCE_INDEX } from './sdk';
import { WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES } from './settings';
import {
  readWikiSourceEntry,
  searchWikiSourceEntries,
  WIKI_SOURCE_MATERIAL_ROOTS,
  WIKI_SOURCE_READ_TOOL,
  WIKI_SOURCE_ROOT,
  WIKI_SOURCE_SEARCH_TOOL,
  wikiSourceReadInputSchema,
  wikiSourceSearchInputSchema,
  type WikiSourceReader,
} from './source';
import {
  checkWikiSummaryDraft,
  WIKI_SUMMARY_CHECK_TOOL,
  wikiSummaryAgentSystemPrompt,
  wikiSummaryAgentToolOffered,
  type WikiSummaryContext,
  type WikiSummaryDraftCheck,
} from './summary';

/** What the lane's answers are checked against, fixed when the lane is prepared. */
const CONTEXT_KEY = 'context';
/** The entries the current turn writes: the group, narrowed by each correction. */
const GROUP_KEY = 'group';
/** Who reported the lane's usage, so it is reported once. */
const USAGE_REPORTER_KEY = 'usage-reporter';
/**
 * The input and output tokens one group's conversation may spend, its
 * corrections and restart included. The one completed Production lane on
 * record wrote 38 entries in 12 requests and 841,146 tokens, cache reads
 * included, so a 64-entry group at that rate needs about 1.4 million; this
 * leaves about seventeen times that, where 800 steps of 200,000-token requests
 * would allow 160 million.
 */
const WIKI_GROUP_CONVERSATION_TOKENS = 24_000_000;
const WIKI_SUMMARY_AGENT_TASK = Object.freeze({
  storagePrefix: 'wiki-summary',
  work: 'generation',
  answerNow: 'The turn\'s step, token or time budget is spent, so no other tool can run. Give your final answer now with '
    + 'the documents you finished; the entries you did not finish are asked for again.',
  conversationTokens: WIKI_GROUP_CONVERSATION_TOKENS,
});

/** What the App configures for the WikiSummaryAgent, beyond what every attempt Agent needs. */
export type WikiSummaryAgentDelivery<Env> = AttemptAgentDelivery<Env> & Readonly<{
  // Named explicitly: the SDK otherwise derives the Agent binding from the
  // class name, which bundling need not preserve.
  agentBinding: string;
  workflowBinding: string;
}>;

/**
 * One Agent per lane of a Wiki generation run, addressed by the run and lane.
 * It holds the settings the run fixed and starts the lane's Workflow, which
 * sequences the groups and selects what the gate accepts; the Agent only
 * reads and writes. Its workspace holds the release's frozen source and the
 * published Wiki SDK's trusted files, and its sandbox an unpacked copy of the
 * SDK with the builtin reference tree. A turn may read and search them, run
 * commands in the sandbox and check its own draft; nothing it can call
 * selects a head, changes visibility, writes KV or edits a source record. The
 * App's class supplies its bindings and model access.
 */
export abstract class WikiSummaryAgent<Env extends Cloudflare.Env & AgentModelEnv> extends AttemptAgent<Env> {
  /** A writing turn waits at most this long, so a turn the object lost within it is recovered, not ended. */
  protected static override submissionRecoveryStaleMs = WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES * 60_000;

  protected override readonly task = WIKI_SUMMARY_AGENT_TASK;

  protected abstract override readonly delivery: WikiSummaryAgentDelivery<Env>;

  /** Fixes the run's settings for this lane and starts its Workflow under a stable run ID. */
  startGeneration(
    input: WikiGenerationWorkflowInput,
    settings: AgentSettings | null,
    workflowRunId: string,
  ): Promise<string> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if (settings !== null) yield* portStep(() => this.storeTurnSettings(settings));
      return yield* portStep(() => this.startAttemptWorkflow({
        workflowBinding: this.delivery.workflowBinding,
        agentBinding: this.delivery.agentBinding,
        workflowRunId,
        params: wikiGenerationWorkflowInputCodec.encode(input),
        metadata: { runId: input.runId, lane: String(input.lane), packageId: input.packageId },
      }));
    }));
  }

  /** The settings the run fixed; `null` when the Agent holds none, as after its release. */
  readGenerationSettings(): Promise<AgentSettings | null> {
    return runPromise(Effect.gen({ self: this }, function* () {
      return (yield* portStep(() => this.readTurnSettings())) ?? null;
    }));
  }

  /**
   * Replaces the release's source in the workspace, copies the published
   * SDK's trusted files beside it and starts the sandbox with the SDK
   * unpacked. Replays write the same files again and start a new sandbox.
   * `false` when this environment runs no containers.
   */
  prepareGeneration(input: WikiSummaryAgentPreparation): Promise<boolean> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const settings = yield* portStep(() => this.readTurnSettings());
      if (settings === undefined) return yield* Effect.fail(new Error('The WikiSummaryAgent has no settings to prepare with'));
      yield* portStep(() => this.replaceMaterials(
        WIKI_SOURCE_ROOT,
        WIKI_SOURCE_MATERIAL_ROOTS,
        input.files,
        (path) => `Refusing the Wiki source path ${JSON.stringify(path)}`,
      ));
      const manifest = yield* portStep(() => this.seedTrustedFiles(settings.sdkRevision));
      yield* portStep(() => this.ctx.storage.put(this.storageKey(CONTEXT_KEY), input.context));
      // The sandbox needs no copy of the source: the source tools read the workspace.
      return yield* portStep(() => this.prepareSandbox(manifest));
    }));
  }

  /**
   * Starts a new conversation for this group, under its own step budget that
   * its corrections and restart share. An Agent that lost its settings opens
   * none, and its turn fails before it reaches the model.
   */
  beginGroup(entryIds: readonly string[]): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      yield* portStep(() => this.clearMessages());
      this.ctx.storage.kv.put(this.storageKey(GROUP_KEY), [...entryIds]);
      const settings = yield* portStep(() => this.readTurnSettings());
      if (settings !== undefined) this.openConversationBudget(settings);
    }));
  }

  /** The Wiki reference tree can be reconstructed from the pinned SDK without replaying a group's work. */
  protected override restoreStoppedCheckout(settings: AgentSettings): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const manifest = yield* portStep(() => readAgentSdkManifest(this.delivery.sdkBucket(this.env), this.delivery.sdk, settings.sdkRevision));
      if (manifest === null) return yield* Effect.fail(new Error('The Wiki SDK commit of this run is no longer available'));
      if (!(yield* portStep(() => this.prepareSandbox(manifest)))) return yield* Effect.fail(new Error('The Wiki sandbox is unavailable'));
    }));
  }

  /** Names the entries a correction still writes; the conversation keeps what it read. */
  narrowGroup(entryIds: readonly string[]): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      this.ctx.storage.kv.put(this.storageKey(GROUP_KEY), [...entryIds]);
    }));
  }

  /**
   * What the lane's turns spent, for one reporter: the lane's Workflow or the
   * reconciliation that settles a lane its Workflow left. The first reporter
   * to ask is recorded, and only it is answered again, so a replayed step
   * reads the same usage and the other reporter reads `null`. An Agent that
   * holds no settings, released or never given any, has nothing to report.
   */
  claimUsageReport(reporter: 'lane' | 'reconciliation'): Promise<WikiGenerationUsage | null> {
    return runPromise(Effect.gen({ self: this }, function* () {
      if ((yield* portStep(() => this.readTurnSettings())) === undefined) return null;
      const { kv } = this.ctx.storage;
      const key = this.storageKey(USAGE_REPORTER_KEY);
      const claimed = kv.get<string>(key);
      if (claimed !== undefined && claimed !== reporter) return null;
      kv.put(key, reporter);
      return yield* portStep(() => this.readModelUsage());
    }));
  }

  /** Releases the lane's Agent, its workspace and its sandbox once its groups are settled. */
  releaseGeneration(): Promise<void> {
    return runPromise(Effect.gen({ self: this }, function* () {
      yield* portStep(() => this.releaseAttempt());
    }));
  }

  /** The tools a writing turn adds to the SDK's file tools. */
  override getTools() {
    return {
      [AGENT_COMMAND_TOOL]: this.commandTool(
        'Runs bash in the run\'s sandbox (default /workspace/sdk), where the Wiki SDK is unpacked with its builtin reference files. '
          + (this.usesDocumentReader
            ? 'For regex searches with context, use rg on an absolute SDK path. Use workspace grep on /workspace/source and /workspace/trusted. '
              + 'Open documents with read(path). Command output is limited to 32 KiB.'
            : 'Returns combined output up to 32 KiB; truncated output is incomplete, so read a long file by ranges.'),
      ),
      ...(this.usesDocumentReader ? this.documentTools(WIKI_SOURCE_ROOT) : {
        [WIKI_SOURCE_READ_TOOL]: tool({
          description: 'Reads one character or Worldbook entry of this release as its author wrote it, whole or by line range. '
            + 'A long entry is returned in parts: continue from the line after `endLine` until `totalLines`.',
          inputSchema: wikiSourceReadInputSchema,
          execute: (input) => runPromise(readWikiSourceEntry(input, this.sourceReader)),
        }),
      }),
      [WIKI_SOURCE_SEARCH_TOOL]: tool({
        description: 'Finds entries of this release by name, keys and text, returning their IDs, readable paths and short excerpts. '
          + 'A result only locates an entry: read it before you use it as evidence.',
        inputSchema: wikiSourceSearchInputSchema,
        execute: (input) => runPromise(searchWikiSourceEntries(input, this.sourceReader)),
      }),
      // The gate's own checks, offered so a draft can pass them before it is given.
      [WIKI_SUMMARY_CHECK_TOOL]: tool({
        description: 'Checks draft documents for entries you are writing against the output schema, the text limits and their citations, '
          + 'returning the problems of each and the entries still without an acceptable document. Give only the documents to check, '
          + 'each once it is final, not your whole draft again. It does not judge whether the writing is faithful or good.',
        inputSchema: z.object({
          answer: z.record(z.string(), z.unknown()).describe('Draft documents in the answer\'s shape, { entries: [...] }, for some or all of the entries'),
        }),
        execute: ({ answer }) => this.checkDraft(answer),
      }),
    };
  }

  private readonly sourceReader: WikiSourceReader = (path) => this.readWorkspaceFile(`${WIKI_SOURCE_ROOT}/${path}`);

  private checkDraft(answer: unknown): Promise<WikiSummaryDraftCheck> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const context = yield* portStep(() => this.ctx.storage.get<WikiSummaryContext>(this.storageKey(CONTEXT_KEY)));
      const group = this.ctx.storage.kv.get<string[]>(this.storageKey(GROUP_KEY));
      const index = parseWikiReferenceIndex(
        (yield* portStep(() => this.readWorkspaceFile(`${AGENT_TRUSTED_ROOT}/${WIKI_SDK_REFERENCE_INDEX}`))) ?? '',
      );
      if (context === undefined || group === undefined || index === null) {
        return yield* Effect.fail(new Error('The WikiSummaryAgent has no prepared group'));
      }
      return checkWikiSummaryDraft(answer, group, context, index);
    }));
  }

  protected override toolOffered(name: string): boolean {
    return wikiSummaryAgentToolOffered(name, this.usesDocumentReader);
  }

  /** The published instructions follow the application's own frame, which no SDK commit can change. */
  protected override systemPrompt(instructions: string): string {
    return wikiSummaryAgentSystemPrompt(instructions);
  }

  protected override toolRefusal(toolName: string): string {
    return `The WikiSummaryAgent cannot use ${toolName}`;
  }
}
