import 'server-only';

import { z } from 'zod';

import {
  agentConversationFailure,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationFailure,
  type AgentConversationStep,
} from '@daoyuan/agent-runtime/conversation';
import type { AgentDuration } from '@daoyuan/agent-runtime/model-retry';
import {
  agentModelId,
  type AgentProvider,
  type AgentSettings,
  type AgentSettingsRows,
} from '@daoyuan/agent-runtime/settings';
import { NO_AGENT_MODEL_USAGE, readAgentModelUsage, type AgentModelUsage } from '@daoyuan/agent-runtime/usage';
import type { AgentWorkspaceFile } from '@daoyuan/agent-runtime/workspace';
import type { ManagedImage } from '@daoyuan/content/images';
import {
  WORKSHOP_RELEASE_ENTRY_ID_PREFIX,
  WORKSHOP_UUID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import { wikiGenerationOperationId } from '../generation-operation-id';
import type {
  WikiGeneratedProposalInput,
  WikiGeneratedRevisionInput,
  WikiGeneratedRevisionOutcome,
  WikiImageRefreshInput,
  WikiImageRefreshOutcome,
  WikiRevisionRejection,
} from '../server/entry-revisions';
import type {
  WikiGenerationEntrySettlement,
  WikiGenerationRunOrigin,
  WikiGenerationRunRecord,
  WikiGenerationRunRecording,
  WikiGenerationSkipReason,
} from '../server/generation-runs';
import type { WikiGenerationTargets } from '../server/generation-source';
import type { WikiGeneratedResultSupersession } from '../server/release-source';
import { wikiReferenceVersionFor, type WikiReferenceIndex } from './references';
import type { WikiSdkManifestV1 } from './sdk';
import { WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES, wikiAgentSettingsPolicy } from './settings';
import {
  wikiGenerationSource,
  wikiSourceEntry,
  wikiSourceMaterialHash,
  wikiSourceMaterials,
  type WikiGenerationSource,
} from './source';
import {
  checkWikiGroupAnswer,
  wikiGroupAnswerSchema,
  wikiGroupProblemLines,
  wikiGroupCorrectionRequest,
  wikiGroupPrompt,
  type WikiGroupAnswer,
  type WikiSummaryContext,
} from './summary';

/**
 * A generation run writes the Wiki documents of one package release: a
 * package's highest available release, or an older one a yank fallback
 * writes from. Its
 * entries are split, in release order, into groups, and the groups are dealt
 * to a few lanes: each lane is one Agent with one conversation and one
 * sandbox, driven by its own Workflow through its groups in turn. Acceptance
 * and selection stay per entry, so one refused document or one failed group
 * holds back nothing else.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "Parallel
 * summarization and automatic publication".
 */

/**
 * The most entries one Agent writes in one conversation (the design's m). A
 * release of up to this many entries stays with one Agent on one lane.
 */
export const WIKI_GENERATION_GROUP_SIZE = 64;
/** The most Agents that work on one package at a time (the design's n). */
export const WIKI_GENERATION_MAX_AGENTS = 4;

/**
 * Deals a run's entries to its lanes: as few groups as hold them at
 * `WIKI_GENERATION_GROUP_SIZE` at most, in release order and of sizes that
 * differ by one at most, so no lane waits on a far larger group than another;
 * group `i` goes to lane `i mod lanes`. The allocation is fixed when the run
 * starts, so the lanes need no coordinator.
 */
export function allocateWikiGenerationLanes(entryIds: readonly string[]): string[][][] {
  const count = Math.ceil(entryIds.length / WIKI_GENERATION_GROUP_SIZE);
  const groups: string[][] = [];
  for (let position = 0, start = 0; position < count; position += 1) {
    const size = Math.floor(entryIds.length / count) + (position < entryIds.length % count ? 1 : 0);
    groups.push(entryIds.slice(start, start + size));
    start += size;
  }
  const lanes: string[][][] = Array.from({ length: Math.min(WIKI_GENERATION_MAX_AGENTS, groups.length) }, () => []);
  for (const [position, group] of groups.entries()) lanes[position % lanes.length]!.push(group);
  return lanes;
}

const uuidSchema = z.string().regex(WORKSHOP_UUID_PATTERN);

/**
 * Input of one lane's Workflow: references and the allocation, never content.
 * The settings the run fixed are held by the lane's Agent. A queued instance
 * outlives a deployment, so this is a persisted lineage.
 */
const workflowInputV1 = z.object({
  runId: uuidSchema,
  lane: z.number().int().min(0).max(WIKI_GENERATION_MAX_AGENTS - 1),
  packageId: packageIdSchemaV1,
  releaseId: uuidSchema,
  version: z.string().min(1),
  /** The operator who started the run; null for an automatic one. */
  actorProfileId: uuidSchema.nullable(),
  // V1's shipped bound, independent of the current group size.
  groups: z.array(z.array(uuidSchema).min(1).max(12)).min(1),
  /** Whether a v1 lane may replace Agent pages written from its own release. */
  rewrite: z.boolean().default(false),
});
/** V2: groups of up to `WIKI_GENERATION_GROUP_SIZE`, and review generation. */
const workflowInput = workflowInputV1.extend({
  groups: z.array(z.array(uuidSchema).min(1).max(WIKI_GENERATION_GROUP_SIZE)).min(1),
  review: z.literal(true).optional(),
});
const workflowEnvelopeV1 = createEnvelopeSchema(1, workflowInputV1);

/**
 * The writer emits v1 whenever it round-trips, as for an automatic lane whose
 * groups stay within twelve; review generation or a larger group needs v2.
 */
export const wikiGenerationWorkflowInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workflowInput,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    workflowEnvelopeV1,
    createEnvelopeSchema(2, workflowInput),
  ]),
  migrate: ({ data }): z.output<typeof workflowInput> => data,
  downlevel: [{
    schemaVersion: 1,
    envelopeSchema: workflowEnvelopeV1,
    lower: ({ review: _review, ...data }) => data,
  }],
});

export type WikiGenerationWorkflowInput = z.output<typeof workflowInput>;

// --- Starting a run ---

export type WikiGenerationRequest = Readonly<{
  packageId: string;
  /** Only these entries of the release; by default every entry the automatic rule would write. */
  entryIds?: readonly string[];
  /** Write proposals instead of selecting revisions. Only a manual run may do this. */
  review?: boolean;
  /** Who or what asks: an operator, or the Registry event an automatic run follows. */
  origin: WikiGenerationRunOrigin;
  /** False only plans: it reports what a run would write and starts nothing. */
  apply: boolean;
}>;

type WikiGenerationUnavailable =
  /** The generation flag is off for this package. */
  | 'disabled'
  | 'unconfigured'
  | 'settings_invalid'
  | 'credential_missing'
  /** The settings name an SDK commit that is not published for this Workshop version. */
  | 'sdk_unavailable';

/** One release's run as a start planned it, and with `apply` started it. */
export type WikiGenerationRunPlan = Readonly<{
  release: Readonly<{ releaseId: string; version: string }>;
  /** True when the run is a yank fallback that writes from an older release. */
  fallback: boolean;
  /** Entries the run writes. */
  entries: number;
  /**
   * Entries of the release it leaves alone, by the automatic rule's reason
   * or because another running run already writes them.
   */
  kept: Readonly<Record<WikiGenerationSkipReason, number>>;
  /** Null when nothing was started: a plan, or a release with nothing to write. */
  runId: string | null;
  /**
   * `workflowRunId` is null in a plan, and in a recorded run for a lane
   * whose Workflow did not start; that lane's entries are recorded failed.
   */
  lanes: readonly Readonly<{ lane: number; groups: number; entries: number; workflowRunId: string | null }>[];
}>;

export type WikiGenerationStart =
  | Readonly<{ status: 'unavailable'; reason: WikiGenerationUnavailable; problems: readonly string[] }>
  | Readonly<{ status: 'not_found' }>
  | Readonly<{
    status: 'ready';
    packageId: string;
    model: string | null;
    sdkRevision: string | null;
    /**
     * One run per release with entries to consider: the highest available
     * release first, then the yank fallbacks. Empty when the package is
     * withdrawn or offers no release.
     */
    runs: readonly WikiGenerationRunPlan[];
  }>;

export type WikiGenerationStartRuntime = Readonly<{
  /** Whether generation is switched on for the package. */
  enabled(packageId: string): Promise<boolean>;
  readSettings(): Promise<AgentSettingsRows>;
  credentialAvailable(provider: AgentProvider): Promise<boolean>;
  readSdkManifest(revision: string): Promise<WikiSdkManifestV1 | null>;
  readTargets(packageId: string): Promise<WikiGenerationTargets | null>;
  newRunId(): string;
  /**
   * Records a run and its entries; called before its first lane starts.
   * `busy` when another running run still writes some of them: nothing is
   * recorded.
   */
  recordRun(record: WikiGenerationRunRecord): Promise<WikiGenerationRunRecording>;
  /** Fails the entries of a lane whose Workflow did not start. */
  failLane(input: Readonly<{ runId: string; lane: number; reason: string }>): Promise<unknown>;
  /**
   * Hands a lane's Agent the run's settings and starts its Workflow under the
   * lane's stable instance ID, so a repeated start finds the same Workflow;
   * returns the Workflow run ID.
   */
  startLane(input: WikiGenerationWorkflowInput, settings: AgentSettings | null): Promise<string>;
  /** Reports an unavailable settings snapshot or a lane dispatch failure. */
  reportStartFailure(error: unknown, lane?: Readonly<{ runId: string; lane: number }>): void;
}>;

/** How often a start asks for a lane's Workflow before it records the lane as not started. */
const LANE_START_ATTEMPTS = 3;

/** Tries the stable instance ID through its configured startup retry budget. */
export async function dispatchWikiGenerationLane(
  input: WikiGenerationWorkflowInput,
  settings: AgentSettings | null,
  runtime: Pick<WikiGenerationStartRuntime, 'startLane' | 'reportStartFailure'>,
): Promise<string | null> {
  const { runId, lane } = input;
  let failure: unknown;
  for (let attempt = 1; attempt <= LANE_START_ATTEMPTS; attempt += 1) {
    try {
      return await runtime.startLane(input, settings);
    } catch (error) {
      failure = error;
    }
  }
  runtime.reportStartFailure(failure, { runId, lane });
  return null;
}

export function withWikiGenerationLaneFailures(
  result: Extract<WikiGenerationStart, { status: 'ready' }>,
  failedWorkflows: ReadonlySet<string>,
): Extract<WikiGenerationStart, { status: 'ready' }> {
  if (failedWorkflows.size === 0) return result;
  return {
    ...result,
    runs: result.runs.map((run) => ({
      ...run,
      lanes: run.lanes.map((lane) => lane.workflowRunId !== null && failedWorkflows.has(lane.workflowRunId)
        ? { ...lane, workflowRunId: null } : lane),
    })),
  };
}

type PreparedWikiGeneration = Exclude<WikiGenerationStart, { status: 'ready' }> | Readonly<{
  status: 'prepared';
  request: WikiGenerationRequest;
  targets: WikiGenerationTargets;
  settings: AgentSettings | null;
}>;

/** Reads the eligibility and model settings used to admit this package's runs. */
export async function prepareWikiGeneration(
  request: WikiGenerationRequest,
  runtime: WikiGenerationStartRuntime,
): Promise<PreparedWikiGeneration> {
  const unavailable = (reason: WikiGenerationUnavailable, problems: readonly string[] = []) => (
    { status: 'unavailable', reason, problems } as const
  );
  if (!(await runtime.enabled(request.packageId))) return unavailable('disabled');
  const targets = await runtime.readTargets(request.packageId);
  if (targets === null) return { status: 'not_found' };
  const review = request.origin.trigger === 'manual' && request.review === true;
  // Pin the available writing settings once per run. Automatic selection can
  // still carry an existing document forward when the settings store is down.
  const rows = await runtime.readSettings().catch((error: unknown) => {
    if (review) throw error;
    runtime.reportStartFailure(error);
    return null;
  });
  const decoded = rows === null ? null : wikiAgentSettingsPolicy.decode(rows);
  if (review) {
    // A proposal always needs a writer. Give the operator its readiness at admission.
    if (decoded?.kind === 'invalid') return unavailable('settings_invalid', decoded.problems);
    if (decoded?.kind !== 'configured') return unavailable('unconfigured');
    if (!(await runtime.credentialAvailable(decoded.settings.provider))) return unavailable('credential_missing');
    if (await runtime.readSdkManifest(decoded.settings.sdkRevision) === null) return unavailable('sdk_unavailable');
  }
  return { status: 'prepared', request, targets, settings: decoded?.kind === 'configured' ? decoded.settings : null };
}

/** Claims each release's final allocation and hands its lanes to the caller for dispatch. */
export async function admitWikiGeneration(
  prepared: PreparedWikiGeneration,
  runtime: Pick<WikiGenerationStartRuntime, 'newRunId' | 'recordRun'>,
  enqueue: (input: WikiGenerationWorkflowInput, settings: AgentSettings | null) => Promise<string | null>,
): Promise<WikiGenerationStart> {
  if (prepared.status !== 'prepared') return prepared;
  const { targets, request, settings } = prepared;
  const wanted = request.entryIds === undefined ? null : new Set(request.entryIds);
  const review = request.origin.trigger === 'manual' && request.review === true;
  const model = settings === null ? null : agentModelId(settings);
  const sdkRevision = settings?.sdkRevision ?? null;
  const actorProfileId = request.origin.trigger === 'manual' ? request.origin.actorProfileId : null;
  const runs: WikiGenerationRunPlan[] = [];
  for (const release of targets.withdrawn ? [] : targets.releases) {
    const candidates = release.entries.filter(({ entryId }) => wanted === null || wanted.has(entryId));
    const claimedSincePlanning = new Set<string>();
    // A proposed summary can be reviewed even when the head is an editor's revision or the
    // entry's content is unchanged since the head's release.
    const refusalOf = (entry: (typeof candidates)[number]): WikiGenerationSkipReason | null => {
      if (entry.inProgress || claimedSincePlanning.has(entry.entryId)) return 'in_progress';
      return review && (entry.refusal === 'human' || entry.refusal === 'unchanged_source'
        || entry.refusal === 'newer_source' && entry.headFromRelease)
        ? null : entry.refusal;
    };
    const plan = () => {
      const kept: Record<WikiGenerationSkipReason, number> = {
        human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0,
      };
      const skipped: { entryId: string; reason: WikiGenerationSkipReason }[] = [];
      const toWrite: string[] = [];
      for (const entry of candidates) {
        const reason = refusalOf(entry);
        if (reason === null) {
          toWrite.push(entry.entryId);
        } else {
          kept[reason] += 1;
          skipped.push({ entryId: entry.entryId, reason });
        }
      }
      return { kept, skipped, allocation: allocateWikiGenerationLanes(toWrite) };
    };

    let planned = plan();
    let runId: string | null = null;
    if (request.apply && planned.allocation.length > 0) {
      const newRunId = runtime.newRunId();
      // Each busy answer names entries of the plan, which the next plan leaves
      // out, so this ends once a plan records or has nothing left to write.
      while (planned.allocation.length > 0) {
        const recording = await runtime.recordRun({
          runId: newRunId,
          releaseId: release.releaseId,
          origin: request.origin,
          scope: wanted === null ? 'release' : 'entries',
          rewrite: review,
          fallback: release.fallback,
          model,
          sdkRevision,
          lanes: planned.allocation.map((groups) => groups.flat()),
          skipped: planned.skipped,
        });
        if (recording.status === 'recorded') {
          runId = newRunId;
          break;
        }
        for (const entryId of recording.entryIds) claimedSincePlanning.add(entryId);
        planned = plan();
      }
    }

    const lanes: WikiGenerationRunPlan['lanes'][number][] = [];
    for (const [lane, groups] of planned.allocation.entries()) {
      const workflowRunId = runId === null ? null : await enqueue({
        runId,
        lane,
        packageId: targets.packageId,
        releaseId: release.releaseId,
        version: release.version,
        actorProfileId,
        groups,
        rewrite: false,
        ...(review ? { review: true as const } : {}),
      }, settings);
      lanes.push({ lane, groups: groups.length, entries: groups.flat().length, workflowRunId });
    }
    runs.push({
      release: { releaseId: release.releaseId, version: release.version },
      fallback: release.fallback,
      entries: planned.allocation.flat(2).length,
      kept: planned.kept,
      runId,
      lanes,
    });
  }
  return {
    status: 'ready',
    packageId: targets.packageId,
    model,
    sdkRevision,
    runs,
  };
}

/**
 * Plans, and with `apply` starts, the generation runs of a package: one for
 * its highest available release and one for each older release a yank
 * fallback writes from. It fixes the model and the SDK commit for all of them
 * and writes only the entries the automatic rule would select a result for,
 * so a rerun, or a release that leaves an entry's content unchanged, costs
 * nothing for entries that already have a current document.
 * The allocation's Agent limit holds per run.
 */
export async function startWikiGeneration(
  request: WikiGenerationRequest,
  runtime: WikiGenerationStartRuntime,
): Promise<WikiGenerationStart> {
  const prepared = await prepareWikiGeneration(request, runtime);
  return admitWikiGeneration(prepared, runtime, async (input, settings) => {
    const workflow = await dispatchWikiGenerationLane(input, settings, runtime);
    if (workflow === null) {
      const { runId, lane } = input;
      try {
        await runtime.failLane({ runId, lane, reason: 'not_started' });
      } catch (error) {
        // The scheduled reconciliation fails the lane's entries later.
        runtime.reportStartFailure(error, { runId, lane });
      }
    }
    return workflow;
  });
}

// --- Running a lane ---

export type WikiGenerationStepPolicy = Readonly<{
  retries: Readonly<{ limit: number; delay: AgentDuration; backoff: 'exponential' }>;
  timeout: AgentDuration;
}>;

/** The durable step surface a lane sequences; the App adapts its Workflow step to it. */
export type WikiGenerationStep = Readonly<{
  do<Result>(name: string, policy: WikiGenerationStepPolicy, callback: () => Promise<Result>): Promise<Result>;
  prompt<Schema extends z.ZodObject>(
    name: string,
    options: Readonly<{ prompt: string; output: Schema; timeout: AgentDuration }>,
  ): Promise<z.infer<Schema>>;
}>;

/** What a lane's Agent is prepared with before its first group. */
export type WikiSummaryAgentPreparation = Readonly<{
  /** The release's source, as files under the Agent's source root. */
  files: readonly AgentWorkspaceFile[];
  context: WikiSummaryContext;
}>;

/** What the Agent spent over the lane, as its provider reported it. */
export type WikiGenerationUsage = AgentModelUsage;

type ReleaseIdentity = Readonly<{ packageId: string; version: string }>;

/**
 * The App's side of a lane: the release's frozen source and images, the
 * published Wiki SDK, the lane's Agent, the selection transaction and the
 * publication start.
 */
export type WikiGenerationLaneRuntime = Readonly<{
  /** The settings the run fixed when it started; null when the lane's Agent holds none. */
  readSettings(): Promise<AgentSettings | null>;
  credentialAvailable(provider: AgentProvider): Promise<boolean>;
  /** The release as the current Registry offers it; null when it offers none. */
  loadRelease(release: ReleaseIdentity): Promise<Parameters<typeof wikiGenerationSource>[0] | null>;
  /** The reference index of a published SDK commit; null when that commit is unavailable. */
  readReferenceIndex(sdkRevision: string): Promise<WikiReferenceIndex | null>;
  /**
   * Prepares one batch of these entries' images. `images` is complete at
   * `pending` zero, by entry ID; null when the Registry offers no such release.
   */
  prepareImages(release: ReleaseIdentity, entryIds: readonly string[]): Promise<Readonly<{
    pending: number;
    created: number;
    images: Readonly<Record<string, readonly ManagedImage[]>>;
  }> | null>;
  /** Seeds the Agent's workspace and sandbox. `false` when this environment runs no containers. */
  prepareAgent(input: WikiSummaryAgentPreparation): Promise<boolean>;
  /** Clears the conversation and names the entries the next turn writes. */
  beginGroup(entryIds: readonly string[]): Promise<void>;
  /** Names the entries a correction still writes, keeping the conversation. */
  narrowGroup(entryIds: readonly string[]): Promise<void>;
  /** Clears a failed turn's conversation, keeping the workspace and settings. */
  clearTurn(): Promise<void>;
  readCommitted(operationIds: readonly string[]): Promise<readonly string[]>;
  /**
   * Carries an entry's Agent head to this release when the Agent would read
   * the entry the same; `unwritten` when it needs a conversation.
   */
  refreshImages(input: WikiImageRefreshInput): Promise<
    | { status: 'selected'; revision: { revisionId: string } }
    | Exclude<WikiImageRefreshOutcome, { status: 'selected' }>
  >;
  select(input: WikiGeneratedRevisionInput): Promise<
    | { status: 'selected'; revision: { revisionId: string } }
    | Exclude<WikiGeneratedRevisionOutcome, { status: 'selected' }>
  >;
  readProposed(runId: string, entryIds: readonly string[]): Promise<readonly string[]>;
  propose(input: WikiGeneratedProposalInput): Promise<boolean>;
  /** Starts one publication run. A failed start loses nothing, so it never throws. */
  startPublication(): Promise<void>;
  readUsage(): Promise<WikiGenerationUsage>;
  /** Records what the lane came to for some of its entries; a replay changes nothing it recorded. */
  settle(runId: string, outcomes: readonly WikiGenerationEntrySettlement[]): Promise<void>;
  /** Fails the entries the lane left unrecorded, for a lane that could not run or stopped. */
  failPending(input: Readonly<{ runId: string; lane: number; reason: string }>): Promise<unknown>;
  /** Releases the Agent, its workspace and its sandbox. */
  release(): Promise<void>;
  reportWarning(error: unknown, phase: 'model_usage' | 'release'): void;
  now(): number;
}>;

export type WikiGenerationEntryOutcome = Readonly<{ entryId: string } & (
  | { status: 'selected'; revisionId: string }
  | { status: 'proposed' }
  /** The automatic rule kept the head, or the entry changed since; the result was discarded. */
  | { status: 'superseded'; reason: WikiGeneratedResultSupersession }
  /** The answer never passed the check. */
  | { status: 'refused'; problems: readonly string[] }
  | {
    status: 'failed';
    reason:
      | WikiRevisionRejection
      | 'not_found'
      | AgentConversationFailure
      /** The conversation's answers and corrections ended without a document for it. */
      | 'unanswered'
      /** An earlier group lost its provider, so the lane stopped. */
      | 'not_run';
  }
)>;

export type WikiGenerationLaneResult = Readonly<{
  runId: string;
  lane: number;
  packageId: string;
  version: string;
}> & (
  | Readonly<{
    status: 'unavailable';
    reason: 'settings_missing' | 'credential_missing' | 'sdk_unavailable' | 'sandbox_unavailable';
    /** Image-only revisions selected before the writing dependency failed. */
    refreshed: number;
  }>
  | Readonly<{
    status: 'completed';
    model: string | null;
    sdkRevision: string | null;
    entries: readonly WikiGenerationEntryOutcome[];
    /** Null when the Agent's final usage read failed. */
    usage: WikiGenerationUsage | null;
    /** When the lane started preparing its images. */
    startedAt: number;
    finishedAt: number;
  }>
);

/** A lane's Workflow input is not one this version reads; retrying cannot change that. */
export class WikiGenerationInputError extends Error {
  override readonly name = 'WikiGenerationInputError';
}

const POLICIES = {
  // Short database transactions and Agent calls that should outlast a brief outage.
  persistence: { retries: { limit: 5, delay: '10 seconds', backoff: 'exponential' }, timeout: '2 minutes' },
  // A release published moments ago may not be readable yet; the retries wait for it.
  prepare: { retries: { limit: 4, delay: '30 seconds', backoff: 'exponential' }, timeout: '15 minutes' },
  stage: { retries: { limit: 2, delay: '30 seconds', backoff: 'exponential' }, timeout: '15 minutes' },
} as const satisfies Record<string, WikiGenerationStepPolicy>;

/** Image preparation stops at a batch; a lane repeats it this many times at most. */
const IMAGE_PREPARATION_ROUNDS = 40;
/** What one entry may send back to the Agent, so one broken document cannot crowd out the rest. */
const RETURNED_PROBLEMS_PER_ENTRY = 8;
/**
 * How many times a group's answer may go back for correction. A correction
 * asks only for the entries still missing or refused, so it costs far less
 * than the first answer, and a large group's first answer is likelier to
 * leave some entries out: a turn that reaches its step limit must answer with
 * what it has.
 */
const WIKI_ANSWER_RETURNS = 3;

/** Whether an entry's outcome is still open to a correction. */
function outstanding(outcome: WikiGenerationEntryOutcome): boolean {
  return outcome.status === 'refused' || (outcome.status === 'failed' && outcome.reason === 'unanswered');
}

function selectionOutcome(
  entryId: string,
  result: Awaited<ReturnType<WikiGenerationLaneRuntime['select']>>,
): WikiGenerationEntryOutcome {
  switch (result.status) {
    case 'selected': return { entryId, status: 'selected', revisionId: result.revision.revisionId };
    case 'superseded': return { entryId, status: 'superseded', reason: result.reason };
    case 'not_found': return { entryId, status: 'failed', reason: 'not_found' };
    case 'rejected': return { entryId, status: 'failed', reason: result.reason };
  }
}

function promptTimeout(minutes: number): AgentDuration {
  const bounded = Math.min(Math.max(Math.trunc(minutes) || 1, 1), WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES);
  return bounded === 1 ? '1 minute' : `${bounded} minutes`;
}

type Prepared = Readonly<{
  status: 'prepared';
  context: WikiSummaryContext;
  model: string;
  sdkRevision: string;
  promptTimeoutMinutes: number;
  startedAt: number;
}>;

/**
 * Carries eligible Agent documents forward to the release's images. For the
 * groups still needing writing, prepares the Agent and runs their conversations.
 * The gate selects each passing document in its own transaction, so they are published
 * as they arrive; the rest return to the Agent under the shared correction
 * allowance. The Agent is released whatever happens.
 */
export async function runWikiGenerationLane(
  payload: unknown,
  step: WikiGenerationStep,
  runtime: WikiGenerationLaneRuntime,
): Promise<WikiGenerationLaneResult> {
  const decoded = wikiGenerationWorkflowInputCodec.safeDecode(payload);
  if (!decoded.success) throw new WikiGenerationInputError('Wiki generation Workflow input is invalid');
  const input = decoded.data.data;
  const identity = { runId: input.runId, lane: input.lane, packageId: input.packageId, version: input.version };
  const release = { packageId: input.packageId, version: input.version };
  const laneEntryIds = input.groups.flat();

  async function completedOutcomes(group: readonly string[], checkpoint?: string): Promise<WikiGenerationEntryOutcome[]> {
    // Existing automatic lanes checkpoint revision IDs at the settle step, so keep those bytes.
    const read = (query: () => Promise<readonly string[]>) => checkpoint === undefined
      ? query()
      : step.do(checkpoint, POLICIES.persistence, async () => [...await query()]);
    if (input.review) {
      const proposed = await read(() => runtime.readProposed(input.runId, group));
      return proposed.map((entryId) => ({ entryId, status: 'proposed' }));
    }
    const entries = group.map((entryId) => ({ entryId, revisionId: wikiGenerationOperationId(input.runId, entryId) }));
    const committed = new Set(await read(() => runtime.readCommitted(entries.map(({ revisionId }) => revisionId))));
    return entries.filter(({ revisionId }) => committed.has(revisionId))
      .map((entry) => ({ ...entry, status: 'selected' }));
  }

  /** Which of a group's operations committed, for a group whose conversation ended in an error. */
  async function settleFailedGroup(
    label: string,
    group: readonly string[],
    reason: AgentConversationFailure,
  ): Promise<WikiGenerationEntryOutcome[]> {
    const completed = await completedOutcomes(group, `${label}: settle`);
    const byEntry = new Map(completed.map((outcome) => [outcome.entryId, outcome]));
    return group.map((entryId) => byEntry.get(entryId) ?? { entryId, status: 'failed', reason });
  }

  /**
   * Checks a round's answer against the entries still to write: the whole
   * group in the first round, then the ones the last return left missing or
   * refused. What passes is selected at once, in its own transaction; what an
   * earlier round settled stays. The rest go back as a correction for only
   * those entries, and the Agent's draft check narrows to them.
   */
  async function gateGroup(
    answer: WikiGroupAnswer,
    group: readonly string[],
    previous: readonly WikiGenerationEntryOutcome[] | undefined,
    prepared: Prepared,
    images: Readonly<Record<string, readonly ManagedImage[]>>,
  ): Promise<AgentAnswerVerdict<WikiGenerationEntryOutcome[]>> {
    const index = await runtime.readReferenceIndex(prepared.sdkRevision);
    if (index === null) throw new Error(`The Wiki SDK commit ${prepared.sdkRevision} is no longer available`);
    const before = new Map((previous ?? []).map((outcome) => [outcome.entryId, outcome]));
    const settled = new Map([...before].filter(([, outcome]) => !outstanding(outcome)));
    // A replayed gate finds what its interrupted run already committed.
    for (const outcome of await completedOutcomes(group)) settled.set(outcome.entryId, outcome);
    const targets = group.filter((entryId) => !settled.has(entryId));
    const check = checkWikiGroupAnswer(answer, targets, prepared.context, index);
    let releaseDocument: ReturnType<WikiGenerationLaneRuntime['loadRelease']> | undefined;
    const outcomes: WikiGenerationEntryOutcome[] = [];
    const returned = new Map<string, readonly string[]>();
    for (const entryId of group) {
      const previousOutcome = settled.get(entryId);
      const accepted = check.accepted.get(entryId);
      if (previousOutcome !== undefined) {
        outcomes.push(previousOutcome);
      } else if (check.missing.has(entryId)) {
        // An entry refused before and left out now keeps its refusal.
        const refused = before.get(entryId);
        const kept = refused?.status === 'refused' ? refused : { entryId, status: 'failed', reason: 'unanswered' } as const;
        returned.set(entryId, kept.status === 'refused' ? kept.problems : []);
        outcomes.push(kept);
      } else if (accepted === undefined) {
        const problems = (check.refused.get(entryId) ?? []).slice(0, RETURNED_PROBLEMS_PER_ENTRY);
        returned.set(entryId, problems);
        outcomes.push({ entryId, status: 'refused', problems });
      } else {
        const document = await (releaseDocument ??= runtime.loadRelease(release));
        const source = document === null ? null : wikiSourceEntry(document, `${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${entryId}`);
        if (source === null) {
          outcomes.push({ entryId, status: 'failed', reason: 'not_found' });
          continue;
        }
        const documentInput = {
          entryId,
          releaseId: input.releaseId,
          content: { ...accepted.content, body: source.text },
          images: images[entryId] ?? [],
          related: accepted.related,
        };
        if (input.review) {
          const proposed = await runtime.propose({ ...documentInput, runId: input.runId, version: input.version });
          outcomes.push(proposed ? { entryId, status: 'proposed' } : { entryId, status: 'failed', reason: 'document_invalid' });
          continue;
        }
        const outcome = await runtime.select({
          ...documentInput,
          runId: input.runId,
          model: prepared.model,
          writingRuleRevision: prepared.sdkRevision,
          sourceMaterialHash: wikiSourceMaterialHash(source),
          actorProfileId: input.actorProfileId,
          rewrite: input.rewrite,
        });
        outcomes.push(selectionOutcome(entryId, outcome));
      }
    }
    if (returned.size === 0) return { accepted: outcomes };
    const remaining = [...returned.keys()];
    await runtime.narrowGroup(remaining);
    const unanswered = outcomes.filter((outcome) => outcome.status === 'failed' && outcome.reason === 'unanswered').length;
    return {
      returned: [
        ...wikiGroupProblemLines(new Map([...returned].filter(([, problems]) => problems.length > 0)), prepared.context),
        ...(unanswered > 0 ? [`${unanswered} of these entries have no document yet`] : []),
      ],
      failure: outcomes,
      request: wikiGroupCorrectionRequest(remaining, check.missing, prepared.context),
    };
  }

  const entries: WikiGenerationEntryOutcome[] = [];
  /** Proposals are already recorded. Settle the other outcomes, then publish any selected revisions. */
  async function recordOutcomes(label: string, outcomes: readonly WikiGenerationEntryOutcome[]): Promise<void> {
    entries.push(...outcomes);
    const unsettled = outcomes.filter((outcome) => outcome.status !== 'proposed');
    if (unsettled.length === 0) return;
    await step.do(`${label}: record`, POLICIES.persistence, async () => {
      await runtime.settle(input.runId, unsettled);
      return null;
    });
    if (!input.review && unsettled.some(({ status }) => status === 'selected')) {
      await step.do(`${label}: publish`, POLICIES.persistence, async () => {
        await runtime.startPublication();
        return null;
      });
    }
  }

  try {
    let startedAt = runtime.now();
    let images: Readonly<Record<string, readonly ManagedImage[]>> | null = null;
    for (let round = 1; images === null; round += 1) {
      // The first batch is also the lane's first read of the published release.
      const policy = round === 1 ? POLICIES.prepare : POLICIES.stage;
      const batch = await step.do(`prepare images ${round}`, policy, async () => {
        const preparation = await runtime.prepareImages(release, laneEntryIds);
        if (preparation === null) throw new Error(`Release ${input.version} of ${input.packageId} is not available`);
        return {
          startedAt,
          pending: preparation.pending,
          created: preparation.created,
          // Only this lane's entries: a step result stays small whatever the release holds.
          images: preparation.pending > 0
            ? null
            : Object.fromEntries(laneEntryIds.map((entryId) => [entryId, preparation.images[entryId] ?? []])),
        };
      });
      // An image checkpoint from an older deployment has no start time.
      if (round === 1) startedAt = batch.startedAt ?? startedAt;
      if (batch.images !== null) {
        images = batch.images;
      } else if (batch.created === 0 || round >= IMAGE_PREPARATION_ROUNDS) {
        throw new Error(`${batch.pending} images of ${input.packageId} ${input.version} stay unprepared`);
      }
    }
    const laneImages = images;

    // An entry whose head the Agent wrote from the same material only takes this release's images.
    const refreshed = input.review ? [] : await step.do('refresh images', POLICIES.persistence, async () => {
      const document = await runtime.loadRelease(release);
      if (document === null) throw new Error(`Release ${input.version} of ${input.packageId} is not available`);
      const outcomes: WikiGenerationEntryOutcome[] = [];
      for (const entryId of laneEntryIds) {
        const source = wikiSourceEntry(document, `${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${entryId}`);
        if (source === null) continue;
        const outcome = await runtime.refreshImages({
          runId: input.runId,
          entryId,
          releaseId: input.releaseId,
          sourceMaterialHash: wikiSourceMaterialHash(source),
          images: laneImages[entryId] ?? [],
        });
        if (outcome.status === 'unwritten') continue;
        outcomes.push(selectionOutcome(entryId, outcome));
      }
      return outcomes;
    });
    await recordOutcomes('refresh images', refreshed);
    const settledByRefresh = new Set(refreshed.map(({ entryId }) => entryId));

    const groups = input.groups.map((planned) => planned.filter((entryId) => !settledByRefresh.has(entryId)));
    if (groups.every((group) => group.length === 0)) {
      return {
        ...identity, status: 'completed', entries,
        model: null, sdkRevision: null, usage: NO_AGENT_MODEL_USAGE,
        startedAt, finishedAt: runtime.now(),
      };
    }

    const prepared = await step.do('prepare agent', POLICIES.prepare, async () => {
      const settings = await runtime.readSettings();
      if (settings === null) return { status: 'unavailable', reason: 'settings_missing' } as const;
      if (!(await runtime.credentialAvailable(settings.provider))) {
        return { status: 'unavailable', reason: 'credential_missing' } as const;
      }
      const index = await runtime.readReferenceIndex(settings.sdkRevision);
      if (index === null) return { status: 'unavailable', reason: 'sdk_unavailable' } as const;
      const document = await runtime.loadRelease(release);
      if (document === null) throw new Error(`Release ${input.version} of ${input.packageId} is not available`);
      const source: WikiGenerationSource = wikiGenerationSource(document);
      const context: WikiSummaryContext = {
        packageId: input.packageId,
        releaseId: input.releaseId,
        version: input.version,
        referenceVersion: wikiReferenceVersionFor(index, source.coreRange),
        entries: source.entries.map(({ entryId, kind, name }) => ({ entryId, kind, name })),
      };
      if (!(await runtime.prepareAgent({ files: wikiSourceMaterials(source), context }))) {
        return { status: 'unavailable', reason: 'sandbox_unavailable' } as const;
      }
      return {
        status: 'prepared',
        context,
        model: agentModelId(settings),
        sdkRevision: settings.sdkRevision,
        promptTimeoutMinutes: settings.promptTimeoutMinutes,
        startedAt,
      } satisfies Prepared;
    });
    if (prepared.status === 'unavailable') {
      await step.do('record unavailable', POLICIES.persistence, async () => {
        await runtime.failPending({ runId: input.runId, lane: input.lane, reason: prepared.reason });
        return null;
      });
      return {
        ...identity,
        status: 'unavailable',
        reason: prepared.reason,
        refreshed: refreshed.filter((entry) => entry.status === 'selected').length,
      };
    }

    let providerLost = false;
    for (const [position, group] of groups.entries()) {
      if (group.length === 0) continue;
      const label = `group ${position + 1}`;
      if (providerLost) {
        const notRun = group.map((entryId) => ({ entryId, status: 'failed', reason: 'not_run' } as const));
        await recordOutcomes(label, notRun);
        continue;
      }
      const isolateTurnFailures = await step.do<true | null>(`${label}: begin`, POLICIES.persistence, async () => {
        await runtime.beginGroup(group);
        return true;
      });
      const conversationStep: AgentConversationStep = {
        do: (name, callback) => step.do(`${label}: ${name}`, POLICIES.stage, callback),
        prompt: (name, { timeoutMinutes, ...prompt }) => step.prompt(`${label}: ${name}`, {
          ...prompt,
          timeout: promptTimeout(timeoutMinutes),
        }),
      };
      let outcomes: WikiGenerationEntryOutcome[];
      try {
        outcomes = await runAgentConversation(conversationStep, {
          name: 'write',
          prompt: wikiGroupPrompt(group, prepared.context),
          output: wikiGroupAnswerSchema,
          timeoutMinutes: prepared.promptTimeoutMinutes,
          answerReturns: WIKI_ANSWER_RETURNS,
          gate: (answer, previous) => gateGroup(answer, group, previous, prepared, laneImages),
          // A restarted conversation lost its reading, so it starts again with the full instructions.
          restartPrompt: (previous) => wikiGroupPrompt(
            previous.filter(outstanding).map(({ entryId }) => entryId),
            prepared.context,
          ),
          clearConversation: () => runtime.clearTurn(),
        });
      } catch (error) {
        let failure = agentConversationFailure(error);
        if (isolateTurnFailures === null && failure === 'turn_failed') {
          // A shipped begin checkpoint is null. The old group may already
          // have recorded later entries as not_run; replay its original disposition.
          failure = error instanceof Error && error.name === 'ThinkPromptError' ? 'provider' : null;
        }
        if (failure === null) throw error;
        outcomes = await settleFailedGroup(label, group, failure);
        providerLost = failure === 'provider';
      }
      await recordOutcomes(label, outcomes);
    }

    const finished = await step.do('read usage', POLICIES.persistence, async () => (
      { usage: await runtime.readUsage(), finishedAt: runtime.now() }
    )).catch((error: unknown) => {
      runtime.reportWarning(error, 'model_usage');
      return null;
    });
    return {
      ...identity,
      status: 'completed',
      model: prepared.model,
      sdkRevision: prepared.sdkRevision,
      entries,
      // A step recorded by an earlier version replays its narrower usage.
      usage: finished === null ? null : readAgentModelUsage(finished.usage),
      startedAt: prepared.startedAt,
      finishedAt: finished?.finishedAt ?? runtime.now(),
    };
  } catch (error) {
    // The run's record must not wait on entries this lane will never settle.
    try {
      await step.do('record interruption', POLICIES.persistence, async () => {
        await runtime.failPending({ runId: input.runId, lane: input.lane, reason: 'interrupted' });
        return null;
      });
    } catch {
      // The original failure is what the Workflow reports.
    }
    throw error;
  } finally {
    await step.do('release agent', POLICIES.persistence, async () => {
      await runtime.release();
      return null;
    }).catch((error: unknown) => runtime.reportWarning(error, 'release'));
  }
}
