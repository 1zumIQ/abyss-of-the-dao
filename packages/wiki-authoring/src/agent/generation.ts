import 'server-only';

import { chunksOf } from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import * as z from 'zod';

import { runPromise } from '@daoyuan/effect-kit/run';

import {
  agentBudgetExhausted,
  agentConversationFailure,
  agentConversationStep,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationBudget,
  type AgentConversationFailure,
  type AgentStepPolicy,
  type AgentWorkflowStep,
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
import { WORKSHOP_UUID_PATTERN, workshopEntryId } from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createEnvelopeSchema, createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { portStep } from '@daoyuan/effect-kit/ports';

import { wikiGenerationOperationId } from '../generation-operation-id';
import type {
  WikiEntryRevision,
  WikiGeneratedProposalInput,
  WikiGeneratedRevisionInput,
  WikiGeneratedRevisionOutcome,
  WikiImageRefreshBatch,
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
import type { WikiReleaseImagePreparation } from '../server/release-images';
import { wikiReferenceVersionFor, type WikiReferenceIndex } from './references';
import type { WikiSdkManifestV1 } from './sdk';
import { WIKI_AGENT_MAX_PINNED_TIMEOUT_MINUTES, wikiAgentSettingsPolicy } from './settings';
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
 * The most lanes, across every run, that write at a time: as many as one run
 * may use, so a full run still writes at its full width while other runs'
 * lanes wait their turn. A lane's Workflow cannot hold this bound itself: its
 * prompt waits for an event, and a waiting instance gives up its place under
 * a Workflow concurrency limit while its Agent's turn runs.
 */
export const WIKI_GENERATION_MAX_WRITING_LANES = 4;
/** How long a lane that may not write yet waits before it asks again; a waiting lane holds no Workflow concurrency. */
const WIKI_GENERATION_ADMISSION_WAIT: AgentDuration = '2 minutes';
/**
 * How long a lane waits to write at most. A full-width run of four 64-entry
 * groups took about a quarter hour of model time per group in the one measured
 * lane, so a day queues dozens of runs ahead of it; past it the lane fails its
 * entries as `admission_timeout` and a rerun writes them.
 */
const WIKI_GENERATION_ADMISSION_LIMIT_MS = 24 * 60 * 60_000;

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

/**
 * One Workflow step whose body is an Effect. The body runs under the step's
 * signal, so a caller that stops waiting stops the body too.
 */
function workflowStep<A>(
  step: WikiGenerationStep,
  name: string,
  policy: AgentStepPolicy,
  body: Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return portStep((signal) => step.do(name, policy, () => runPromise(body, { signal })));
}

/** How often a start asks for a lane's Workflow before it records the lane as not started. */
const LANE_START_ATTEMPTS = 3;

/** One lane start under its retry budget: the stable instance ID makes a repeated start safe. */
const startLaneWithinBudget = Effect.fn('wiki-authoring.start_lane')(function* (
  input: WikiGenerationWorkflowInput,
  settings: AgentSettings | null,
  runtime: Pick<WikiGenerationStartRuntime, 'startLane'>,
) {
  return yield* Effect.tryPromise({
    try: () => runtime.startLane(input, settings),
    // The last start's failure is reported as raised.
    catch: (cause) => cause,
  }).pipe(Effect.retry(Schedule.recurs(LANE_START_ATTEMPTS - 1)));
});

/** Tries the stable instance ID through its configured startup retry budget. */
export const dispatchWikiGenerationLane = Effect.fn('wiki-authoring.dispatch-wiki-generation-lane')(function* (
  input: WikiGenerationWorkflowInput,
  settings: AgentSettings | null,
  runtime: Pick<WikiGenerationStartRuntime, 'startLane' | 'reportStartFailure'>,
): Effect.fn.Return<string | null, unknown> {
  const { runId, lane } = input;
  return yield* startLaneWithinBudget(input, settings, runtime).pipe(
    // A lane that never started is reported here and recorded by the caller.
    Effect.catch((failure) => Effect.sync(() => {
      runtime.reportStartFailure(failure, { runId, lane });
      return null;
    })),
  );
});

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
export const prepareWikiGeneration = Effect.fn('wiki-authoring.prepare-wiki-generation')(function* (
  request: WikiGenerationRequest,
  runtime: Pick<WikiGenerationStartRuntime,
    'enabled' | 'readTargets' | 'readSettings' | 'credentialAvailable' | 'readSdkManifest' | 'reportStartFailure'>,
): Effect.fn.Return<PreparedWikiGeneration, unknown> {
  const unavailable = (reason: WikiGenerationUnavailable, problems: readonly string[] = []) => (
    { status: 'unavailable', reason, problems } as const
  );
  if (!(yield* portStep(() => runtime.enabled(request.packageId)))) return unavailable('disabled');
  const targets = yield* portStep(() => runtime.readTargets(request.packageId));
  if (targets === null) return { status: 'not_found' };
  const review = request.origin.trigger === 'manual' && request.review === true;
  // Pin the available writing settings once per run. Automatic selection can
  // still carry an existing document forward when the settings store is down.
  const rows = yield* portStep(() => runtime.readSettings()).pipe(
    // Only a review needs the settings now; otherwise the failure is reported and selection goes on.
    Effect.catch((error) => review ? Effect.fail(error) : Effect.sync(() => {
      runtime.reportStartFailure(error);
      return null;
    })),
  );
  const decoded = rows === null ? null : wikiAgentSettingsPolicy.decode(rows);
  if (review) {
    // A proposal always needs a writer. Give the operator its readiness at admission.
    if (decoded?.kind === 'invalid') return unavailable('settings_invalid', decoded.problems);
    if (decoded?.kind !== 'configured') return unavailable('unconfigured');
    if (!(yield* portStep(() => runtime.credentialAvailable(decoded.settings.provider)))) return unavailable('credential_missing');
    if ((yield* portStep(() => runtime.readSdkManifest(decoded.settings.sdkRevision))) === null) return unavailable('sdk_unavailable');
  }
  return { status: 'prepared', request, targets, settings: decoded?.kind === 'configured' ? decoded.settings : null };
});

/** Claims each release's final allocation and hands its lanes to the caller for dispatch. */
export const admitWikiGeneration = Effect.fn('wiki-authoring.admit-wiki-generation')(function* (
  prepared: PreparedWikiGeneration,
  runtime: Readonly<{
    newRunId: WikiGenerationStartRuntime['newRunId'];
    recordRun(record: WikiGenerationRunRecord): Effect.Effect<WikiGenerationRunRecording, unknown>;
  }>,
  enqueue: (input: WikiGenerationWorkflowInput, settings: AgentSettings | null) => Effect.Effect<string | null, unknown>,
): Effect.fn.Return<WikiGenerationStart, unknown> {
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
      const skipped: WikiGenerationRunRecord['skipped'][number][] = [];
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
        const recording = yield* runtime.recordRun({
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
      const workflowRunId = runId === null ? null : (yield* enqueue({
        runId,
        lane,
        packageId: targets.packageId,
        releaseId: release.releaseId,
        version: release.version,
        actorProfileId,
        groups,
        rewrite: false,
        ...(review ? { review: true as const } : {}),
      }, settings));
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
});

/**
 * Plans, and with `apply` starts, the generation runs of a package: one for
 * its highest available release and one for each older release a yank
 * fallback writes from. It fixes the model and the SDK commit for all of them
 * and writes only the entries the automatic rule would select a result for,
 * so a rerun, or a release that leaves an entry's content unchanged, costs
 * nothing for entries that already have a current document.
 * The allocation's Agent limit holds per run.
 */
export function startWikiGeneration(
  request: WikiGenerationRequest,
  runtime: WikiGenerationStartRuntime,
): Promise<WikiGenerationStart> {
  return runPromise(Effect.gen(function* () {
    const prepared = yield* prepareWikiGeneration(request, runtime);
    const admission = {
      newRunId: () => runtime.newRunId(),
      recordRun: (record: WikiGenerationRunRecord) => portStep(() => runtime.recordRun(record)),
    };
    return yield* admitWikiGeneration(prepared, admission, (input, settings) => Effect.gen(function* () {
      const workflow = yield* dispatchWikiGenerationLane(input, settings, runtime);
      if (workflow === null) {
        const { runId, lane } = input;
        yield* portStep(() => runtime.failLane({ runId, lane, reason: 'not_started' })).pipe(
          // The scheduled reconciliation fails the lane's entries later.
          Effect.catch((error) => Effect.sync(() => runtime.reportStartFailure(error, { runId, lane }))),
        );
      }
      return workflow;
    }));
  }));
}

// --- Running a lane ---

/** The durable step surface a lane sequences, which also waits between attempts. */
export type WikiGenerationStep = AgentWorkflowStep & Readonly<{
  executionId: string;
  sleep(name: string, duration: AgentDuration): Promise<void>;
}>;

/** What a lane's Agent is prepared with before its first group. */
export type WikiSummaryAgentPreparation = Readonly<{
  /** The release's source, as files under the Agent's source root. */
  files: readonly AgentWorkspaceFile[];
  context: WikiSummaryContext;
}>;

/** What the Agent spent over the lane, as its provider reported it. */
export type WikiGenerationUsage = AgentModelUsage;

type LaneIdentity = Readonly<Pick<WikiGenerationWorkflowInput, 'runId' | 'lane' | 'packageId' | 'version'>>;
type ReleaseIdentity = Pick<LaneIdentity, 'packageId' | 'version'>;
type EntryImages = Readonly<Record<string, readonly ManagedImage[]>>;
type RefreshSource = Omit<WikiImageRefreshBatch['entries'][number], 'images'>;
type PreparationStage = 'image_preparation' | 'image_refresh' | 'agent_preparation' | 'admission_check';
type InterruptionReason = 'interrupted' | `${PreparationStage}_${'failed' | 'timeout'}`;

function preparationFailure<Stage extends PreparationStage>(stage: Stage, error: unknown) {
  const timeout = error instanceof Error && (
    error.name === 'WorkflowTimeoutError' || error.message.startsWith('WorkflowTimeoutError:')
  );
  return `${stage}_${timeout ? 'timeout' : 'failed'}` as const;
}

// The first admission check shares a shipped step with Agent setup. Workflows
// can replay its error with only the message, without running the query again.
class WikiAdmissionError extends Data.TaggedError('WikiAdmissionError')<{
  readonly message: ReturnType<typeof preparationFailure<'admission_check'>>;
  readonly cause: unknown;
}> {}

type SelectionResult =
  | Readonly<{ status: 'selected'; revision: Pick<WikiEntryRevision, 'revisionId'> }>
  | Exclude<WikiGeneratedRevisionOutcome, { status: 'selected' }>;

type PreparedImages = Pick<WikiReleaseImagePreparation, 'pending' | 'created'> & Readonly<{
  images: EntryImages;
  /** Available inside the preparation step. Only source hashes enter its checkpoint. */
  document: Parameters<typeof wikiSourceEntry>[0];
}>;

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
   * Prepares one batch of images for the requested entries only. `images` is
   * complete at `pending` zero, by entry ID; null for an unavailable release.
   */
  prepareImages(release: ReleaseIdentity, entryIds: readonly string[], remaining?: number): Promise<PreparedImages | null>;
  /**
   * Whether the lane may start writing now, under the bound of
   * `WIKI_GENERATION_MAX_WRITING_LANES` lanes writing across every run.
   */
  admitWriting(lane: Readonly<{ runId: string; lane: number }>): Promise<boolean>;
  /** Seeds the Agent's workspace and sandbox. `false` when this environment runs no containers. */
  prepareAgent(input: WikiSummaryAgentPreparation): Promise<boolean>;
  /** Clears the conversation, names the entries the next turn writes and opens the group's step and token budget. */
  beginGroup(entryIds: readonly string[]): Promise<void>;
  /** The open group's cumulative budget and what it spent; `null` for an Agent that opened none. */
  readConversationBudget(): Promise<AgentConversationBudget | null>;
  /** Names the entries a correction still writes, keeping the conversation. */
  narrowGroup(entryIds: readonly string[]): Promise<void>;
  /** Clears a failed turn's conversation, keeping the workspace and settings. */
  clearTurn(): Promise<void>;
  readCommitted(operationIds: readonly string[]): Promise<readonly string[]>;
  /** Carries matching Agent heads to this release. Omitted entries still need a conversation. */
  refreshImages(input: WikiImageRefreshBatch): Promise<ReadonlyMap<string, SelectionResult>>;
  select(input: WikiGeneratedRevisionInput): Promise<SelectionResult>;
  readProposed(runId: string, entryIds: readonly string[]): Promise<readonly string[]>;
  propose(input: WikiGeneratedProposalInput): Promise<boolean>;
  /**
   * Starts one publication run of this package. A failed start loses
   * nothing, so it never throws.
   */
  startPublication(packageId: string): Promise<void>;
  /**
   * What the lane's Agent spent, claimed for one report: `null` once its
   * Agent was released or reconciliation already reported it, so a lane's
   * usage is reported once whoever settles it.
   */
  claimUsage(): Promise<WikiGenerationUsage | null>;
  /** Reports what a lane that stopped on an error came to and spent; the error still fails the lane. */
  observeInterruption(interruption: WikiGenerationLaneInterruption): void;
  /** Records what the lane came to for some of its entries; a replay changes nothing it recorded. */
  settle(runId: string, outcomes: readonly WikiGenerationEntrySettlement[]): Promise<void>;
  /** Fails the entries the lane left unrecorded, for a lane that could not run or stopped. */
  failPending(input: Readonly<{ runId: string; lane: number; reason: string }>): Promise<unknown>;
  /** Releases the Agent, its workspace and its sandbox. */
  release(): Promise<void>;
  reportWarning(error: unknown, phase: 'model_usage' | 'release' | 'conversation_budget' | 'record_interruption'): void;
  now(): number;
}>;

/** Proposals are stored at the gate. Their document never leaves that transaction in a lane result. */
export type WikiGenerationEntryOutcome =
  | Exclude<WikiGenerationEntrySettlement, { status: 'proposed' | 'failed' }>
  | Omit<Extract<WikiGenerationEntrySettlement, { status: 'proposed' }>, 'proposal'>
  | (Extract<WikiGenerationEntrySettlement, { status: 'failed' }> & Readonly<{
    reason: WikiRevisionRejection | 'not_found' | AgentConversationFailure | 'unanswered' | 'not_run';
  }>);

type LaneMeasurements = LaneIdentity & Readonly<{
  entries: readonly WikiGenerationEntryOutcome[];
  /** Null when the Agent's usage read failed or reconciliation already reported it. */
  usage: WikiGenerationUsage | null;
  startedAt: number;
  finishedAt: number;
}>;

export type WikiGenerationLaneResult =
  | (LaneIdentity & Readonly<{
    status: 'unavailable';
    reason: 'settings_missing' | 'credential_missing' | 'sdk_unavailable' | 'sandbox_unavailable' | 'admission_timeout';
    refreshed: number;
  }>)
  | (LaneMeasurements & Readonly<{
    status: 'completed';
    model: string | null;
    sdkRevision: string | null;
  }>);

/** The entries settled and usage claimed before the Workflow rethrows the interruption. */
export type WikiGenerationLaneInterruption = LaneMeasurements & Readonly<{ reason: InterruptionReason }>;

/**
 * A lane's Workflow input is not one this version reads; retrying cannot
 * change that. Its tag and reason name the run's failure record; the
 * decoder's issues are its cause.
 */
export class WikiGenerationInputError extends Error {
  override readonly name = 'WikiGenerationInputError';
  readonly _tag = 'WikiGenerationInputError';
  readonly reason = 'input_invalid';
}

const POLICIES = {
  // Short database transactions and Agent calls that should outlast a brief outage.
  persistence: { retries: { limit: 5, delay: '10 seconds', backoff: 'exponential' }, timeout: '2 minutes' },
  // A release published moments ago may not be readable yet; the retries wait for it.
  prepare: { retries: { limit: 4, delay: '30 seconds', backoff: 'exponential' }, timeout: '15 minutes' },
  stage: { retries: { limit: 2, delay: '30 seconds', backoff: 'exponential' }, timeout: '15 minutes' },
} as const satisfies Record<string, AgentStepPolicy>;

/** Image preparation stops at a batch; a lane repeats it this many times at most. */
const IMAGE_PREPARATION_ROUNDS = 40;
/** Bound locked selections per two-minute step, even when all heads match. */
const IMAGE_REFRESH_BATCH_SIZE = 16;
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
  result: SelectionResult,
): WikiGenerationEntryOutcome {
  switch (result.status) {
    case 'selected': return { entryId, status: 'selected', revisionId: result.revision.revisionId };
    case 'superseded': return { entryId, status: 'superseded', reason: result.reason };
    case 'not_found': return { entryId, status: 'failed', reason: 'not_found' };
    case 'rejected': return { entryId, status: 'failed', reason: result.reason };
  }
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
 * groups still needing writing, waits until the lane may write, prepares the
 * Agent and runs their conversations, each under its own cumulative step
 * budget. The gate selects each passing document in its own transaction, so
 * they are published as they arrive; the rest return to the Agent under the
 * shared correction allowance while the budget lasts. A lane that stops on an
 * error reports what its Agent spent. The Agent is released whatever happens.
 */
export function runWikiGenerationLane(
  payload: unknown,
  step: WikiGenerationStep,
  runtime: WikiGenerationLaneRuntime,
): Promise<WikiGenerationLaneResult> {
  return runPromise(Effect.gen(function* () {
    const decoded = wikiGenerationWorkflowInputCodec.safeDecode(payload);
    if (!decoded.success) {
      return yield* Effect.fail(new WikiGenerationInputError('Wiki generation Workflow input is invalid', { cause: decoded.error }));
    }
    const input = decoded.data.data;
    const identity = { runId: input.runId, lane: input.lane, packageId: input.packageId, version: input.version };
    const release = { packageId: input.packageId, version: input.version };
    const laneEntryIds = input.groups.flat();

    const completedOutcomes = Effect.fn('wiki-authoring.completed-outcomes')(function* (
      group: readonly string[],
      checkpoint?: string,
    ): Effect.fn.Return<WikiGenerationEntryOutcome[], unknown> {
      // Existing automatic lanes checkpoint revision IDs at the settle step, so keep those bytes.
      const read = (query: () => Promise<readonly string[]>): Effect.Effect<readonly string[], unknown> => (
        checkpoint === undefined
          ? portStep(query)
          : workflowStep(step, checkpoint, POLICIES.persistence, portStep(query).pipe(Effect.map((ids) => [...ids])))
      );
      if (input.review) {
        const proposed = yield* read(() => runtime.readProposed(input.runId, group));
        return proposed.map((entryId) => ({ entryId, status: 'proposed' }));
      }
      const entries = group.map((entryId) => ({ entryId, revisionId: wikiGenerationOperationId(input.runId, entryId) }));
      const committed = new Set(yield* read(() => runtime.readCommitted(entries.map(({ revisionId }) => revisionId))));
      return entries.filter(({ revisionId }) => committed.has(revisionId))
        .map((entry) => ({ ...entry, status: 'selected' }));
    });

    /** Which of a group's operations committed, for a group whose conversation ended in an error. */
    const settleFailedGroup = Effect.fn('wiki-authoring.settle-failed-group')(function* (
      label: string,
      group: readonly string[],
      reason: AgentConversationFailure,
    ): Effect.fn.Return<WikiGenerationEntryOutcome[], unknown> {
      const completed = yield* completedOutcomes(group, `${label}: settle`);
      const byEntry = new Map(completed.map((outcome) => [outcome.entryId, outcome]));
      return group.map((entryId) => byEntry.get(entryId) ?? { entryId, status: 'failed', reason });
    });

    /**
     * Checks a round's answer against the entries still to write: the whole
     * group in the first round, then the ones the last return left missing or
     * refused. What passes is selected at once, in its own transaction; what an
     * earlier round settled stays. The rest go back as a correction for only
     * those entries, and the Agent's draft check narrows to them.
     */
    const gateGroup = Effect.fn('wiki-authoring.gate-group')(function* (
      answer: WikiGroupAnswer,
      group: readonly string[],
      previous: readonly WikiGenerationEntryOutcome[] | undefined,
      prepared: Prepared,
      images: EntryImages,
    ): Effect.fn.Return<AgentAnswerVerdict<WikiGenerationEntryOutcome[]>, unknown> {
      const byEntry = new Map((previous ?? []).map((outcome) => [outcome.entryId, outcome]));
      const needsAnswer = (entryId: string) => {
        const outcome = byEntry.get(entryId);
        return outcome === undefined || outstanding(outcome);
      };
      const inGroupOrder = () => group.map((entryId) => byEntry.get(entryId)!);
      // A replay can find new writes among the entries this round still needed.
      const pending = group.filter(needsAnswer);
      for (const outcome of (yield* completedOutcomes(pending))) byEntry.set(outcome.entryId, outcome);
      const targets = pending.filter(needsAnswer);
      if (targets.length === 0) return { accepted: inGroupOrder(), measurements: { targets: 0, passed: 0 } };

      const index = yield* portStep(() => runtime.readReferenceIndex(prepared.sdkRevision));
      if (index === null) return yield* Effect.fail(new Error(`The Wiki SDK commit ${prepared.sdkRevision} is no longer available`));
      const check = checkWikiGroupAnswer(answer, targets, prepared.context, index);
      // Measure the draft against this round's targets, before selection can lose a race to another writer.
      const measurements = { targets: targets.length, passed: check.accepted.size };
      const document = check.accepted.size > 0 ? (yield* portStep(() => runtime.loadRelease(release))) : null;
      for (const entryId of targets) {
        const accepted = check.accepted.get(entryId);
        if (check.missing.has(entryId)) {
          // An entry refused before and left out now keeps its refusal.
          const refused = byEntry.get(entryId);
          const kept = refused?.status === 'refused' ? refused : { entryId, status: 'failed', reason: 'unanswered' } as const;
          byEntry.set(entryId, kept);
        } else if (accepted === undefined) {
          const problems = (check.refused.get(entryId) ?? []).slice(0, RETURNED_PROBLEMS_PER_ENTRY);
          byEntry.set(entryId, { entryId, status: 'refused', problems });
        } else {
          const source = document === null ? null : wikiSourceEntry(document, workshopEntryId(entryId));
          if (source === null) {
            byEntry.set(entryId, { entryId, status: 'failed', reason: 'not_found' });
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
            const proposed = yield* portStep(() => runtime.propose({ ...documentInput, runId: input.runId, version: input.version }));
            byEntry.set(entryId, proposed ? { entryId, status: 'proposed' } : { entryId, status: 'failed', reason: 'document_invalid' });
            continue;
          }
          const outcome = yield* portStep(() => runtime.select({
            ...documentInput,
            runId: input.runId,
            model: prepared.model,
            writingRuleRevision: prepared.sdkRevision,
            sourceMaterialHash: wikiSourceMaterialHash(source),
            actorProfileId: input.actorProfileId,
            rewrite: input.rewrite,
          }));
          byEntry.set(entryId, selectionOutcome(entryId, outcome));
        }
      }
      const outcomes = inGroupOrder();
      const remaining = outcomes.filter(outstanding).map(({ entryId }) => entryId);
      if (remaining.length === 0) return { accepted: outcomes, measurements };
      yield* portStep(() => runtime.narrowGroup(remaining));
      const refusals = new Map(outcomes.filter((outcome) => outcome.status === 'refused')
        .map(({ entryId, problems }) => [entryId, problems]));
      const unanswered = remaining.length - refusals.size;
      return {
        measurements,
        returned: [
          ...wikiGroupProblemLines(refusals, prepared.context),
          ...(unanswered > 0 ? [`${unanswered} of these entries have no document yet`] : []),
        ],
        failure: outcomes,
        request: wikiGroupCorrectionRequest(remaining, check.missing, prepared.context),
      };
    });

    const entries: WikiGenerationEntryOutcome[] = [];
    // Proposals and selections commit independently of the run's record step.
    const recordOutcomes = Effect.fn('wiki-authoring.record-outcomes')(function* (
      label: string,
      outcomes: readonly WikiGenerationEntryOutcome[],
    ) {
      const unsettled = outcomes.filter((outcome) => outcome.status !== 'proposed');
      if (unsettled.length > 0) {
        yield* workflowStep(step, `${label}: record`, POLICIES.persistence,
          portStep(() => runtime.settle(input.runId, unsettled)).pipe(Effect.as(null))).pipe(
          Effect.tapError(() => Effect.sync(() => {
            entries.push(...outcomes.filter(({ status }) => status === 'proposed' || status === 'selected'));
          })),
        );
      }
      entries.push(...outcomes);
    });

    const publishSelections = Effect.fn('wiki-authoring.publish-selections')(function* (
      label: string,
      outcomes: readonly WikiGenerationEntryOutcome[],
    ) {
      if (outcomes.some(({ status }) => status === 'selected')) {
        yield* workflowStep(step, `${label}: publish`, POLICIES.persistence,
          portStep(() => runtime.startPublication(input.packageId)).pipe(Effect.as(null)));
      }
    });

    let startedAt = runtime.now();
    let interruptionReason: InterruptionReason = 'interrupted';
    // Observe the step's failure outside its callback. Workflows may time out
    // the callback or replay a failure without entering it.
    const during = (stage: PreparationStage) => Effect.tapError((error: unknown) => Effect.sync(() => {
      const message = stage === 'agent_preparation' && error instanceof Error
        ? error.message.replace(/^WikiAdmissionError: /u, '') : undefined;
      interruptionReason = message === 'admission_check_failed' || message === 'admission_check_timeout'
        ? message
        : preparationFailure(stage, error);
    }));

    function refreshSources(document: PreparedImages['document']): RefreshSource[] {
      return laneEntryIds.flatMap((entryId) => {
        const source = wikiSourceEntry(document, workshopEntryId(entryId));
        return source === null ? [] : [{ entryId, sourceMaterialHash: wikiSourceMaterialHash(source) }];
      });
    }

    const prepareImages = Effect.fn('wiki-authoring.prepare-images')(function* () {
      // The release and lane membership are immutable. Earlier checkpoints
      // already recorded the unclaimed suffix of this same queue as pending.
      let remaining: number | undefined;
      for (let round = 1; ; round += 1) {
        const policy = round === 1 ? POLICIES.prepare : POLICIES.stage;
        const batch = yield* workflowStep(step, `prepare images ${round}`, policy, Effect.gen(function* () {
          const preparation = yield* portStep(() => runtime.prepareImages(release, laneEntryIds, remaining));
          if (preparation === null) return yield* Effect.fail(new Error(`Release ${input.version} of ${input.packageId} is not available`));
          const { pending, created, images, document } = preparation;
          // Pin the exact batch membership for replay without checkpointing the release.
          return {
            startedAt, pending, created,
            images: pending > 0 ? null : images,
            ...(!input.review && pending === 0
              ? { refreshBatches: chunksOf(refreshSources(document), IMAGE_REFRESH_BATCH_SIZE) }
              : {}),
          };
        }));
        if (round === 1) startedAt = batch.startedAt ?? startedAt;
        if (batch.images !== null) return { images: batch.images, refreshBatches: batch.refreshBatches };
        if (batch.created === 0 || round >= IMAGE_PREPARATION_ROUNDS) {
          return yield* Effect.fail(new Error(`${batch.pending} images of ${input.packageId} ${input.version} stay unprepared`));
        }
        remaining = batch.pending;
      }
    });

    const refreshImages = Effect.fn('wiki-authoring.refresh-images')(function* (
      images: EntryImages,
      batches: readonly (readonly RefreshSource[])[] | undefined,
    ) {
      const refresh = (sources: readonly RefreshSource[]) => portStep(() => runtime.refreshImages({
        runId: input.runId, releaseId: input.releaseId,
        entries: sources.map((source) => ({ ...source, images: images[source.entryId] ?? [] })),
      })).pipe(Effect.map((results) => Array.from(results, ([entryId, outcome]) => selectionOutcome(entryId, outcome))));

      if (batches === undefined) {
        // An older lane may already have recorded the whole-lane step.
        const outcomes = yield* workflowStep(step, 'refresh images', POLICIES.persistence, Effect.gen(function* () {
          const document = yield* portStep(() => runtime.loadRelease(release));
          if (document === null) return yield* Effect.fail(new Error(`Release ${input.version} of ${input.packageId} is not available`));
          return yield* refresh(refreshSources(document));
        }));
        return yield* recordOutcomes('refresh images', outcomes);
      }
      for (const [index, batch] of batches.entries()) {
        const label = `refresh images ${index + 1}`;
        const outcomes = yield* workflowStep(step, label, POLICIES.persistence, refresh(batch));
        yield* recordOutcomes(label, outcomes);
      }
    });

    const runLane = Effect.gen(function* () {
      const { images: laneImages, refreshBatches } = yield* prepareImages().pipe(during('image_preparation'));
      if (!input.review) {
        // Publish settled selections once, even if a later refresh batch fails.
        yield* refreshImages(laneImages, refreshBatches).pipe(
          during('image_refresh'),
          Effect.onExit(() => publishSelections('refresh images', entries)),
        );
      }
      const settledByRefresh = new Set(entries.map(({ entryId }) => entryId));
      const groups = input.groups.map((planned) => planned.filter((entryId) => !settledByRefresh.has(entryId)));
      if (groups.every((group) => group.length === 0)) {
        return {
          ...identity, status: 'completed', entries,
          model: null, sdkRevision: null, usage: NO_AGENT_MODEL_USAGE,
          startedAt, finishedAt: runtime.now(),
        } satisfies WikiGenerationLaneResult;
      }

      const admitWriting = portStep(() => runtime.admitWriting({ runId: input.runId, lane: input.lane }));
      // `prepare agent` keeps the name lanes recorded before admission existed, so their checkpoints replay.
      const prepareAgent = (name: string, admit: boolean) => workflowStep(step, name, POLICIES.prepare, Effect.gen(function* () {
        const settings = yield* portStep(() => runtime.readSettings());
        if (settings === null) return { status: 'unavailable', reason: 'settings_missing' } as const;
        if (!(yield* portStep(() => runtime.credentialAvailable(settings.provider)))) {
          return { status: 'unavailable', reason: 'credential_missing' } as const;
        }
        const index = yield* portStep(() => runtime.readReferenceIndex(settings.sdkRevision));
        if (index === null) return { status: 'unavailable', reason: 'sdk_unavailable' } as const;
        // Wait before the sandbox starts, so a queued lane holds no container.
        if (admit) {
          const admitted = yield* admitWriting.pipe(Effect.mapError((cause) => new WikiAdmissionError({
            message: preparationFailure('admission_check', cause), cause,
          })));
          if (!admitted) return { status: 'queued', queuedAt: runtime.now() } as const;
        }
        const document = yield* portStep(() => runtime.loadRelease(release));
        if (document === null) return yield* Effect.fail(new Error(`Release ${input.version} of ${input.packageId} is not available`));
        const source: WikiGenerationSource = wikiGenerationSource(document);
        const context: WikiSummaryContext = {
          packageId: input.packageId,
          releaseId: input.releaseId,
          version: input.version,
          referenceVersion: wikiReferenceVersionFor(index, source.coreRange),
          entries: source.entries.map(({ entryId, kind, name }) => ({ entryId, kind, name })),
        };
        if (!(yield* portStep(() => runtime.prepareAgent({ files: wikiSourceMaterials(source), context })))) {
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
      }));
      const first = yield* prepareAgent('prepare agent', true).pipe(during('agent_preparation'));
      let prepared: Exclude<typeof first, { status: 'queued' }> | Readonly<{ status: 'unavailable'; reason: 'admission_timeout' }>;
      if (first.status === 'queued') {
        // Only admission is asked while the lane waits; the checks run once more when it may write.
        let admitted = false;
        for (let poll = 1; !admitted; poll += 1) {
          yield* portStep(() => step.sleep(`wait to write ${poll}`, WIKI_GENERATION_ADMISSION_WAIT));
          const admission = yield* workflowStep(step, `admit to write ${poll}`, POLICIES.persistence, Effect.gen(function* () {
            return {
              admitted: yield* admitWriting,
              checkedAt: runtime.now(),
            };
          })).pipe(during('admission_check'));
          admitted = admission.admitted;
          if (!admitted && admission.checkedAt - first.queuedAt >= WIKI_GENERATION_ADMISSION_LIMIT_MS) break;
        }
        const ready = admitted ? (yield* prepareAgent('prepare agent after admission', false).pipe(during('agent_preparation'))) : null;
        // That step asks no admission, so it never queues.
        if (ready?.status === 'queued') return yield* Effect.fail(new Error('An admitted Wiki generation lane was queued again'));
        prepared = ready ?? { status: 'unavailable', reason: 'admission_timeout' };
      } else {
        prepared = first;
      }
      if (prepared.status === 'unavailable') {
        const { reason } = prepared;
        yield* workflowStep(step, 'record unavailable', POLICIES.persistence, Effect.gen(function* () {
          yield* portStep(() => runtime.failPending({ runId: input.runId, lane: input.lane, reason }));
          return null;
        }));
        return {
          ...identity,
          status: 'unavailable',
          reason,
          refreshed: entries.filter((entry) => entry.status === 'selected').length,
        } satisfies WikiGenerationLaneResult;
      }
      const ready = prepared;

      let providerLost = false;
      for (const [position, group] of groups.entries()) {
        if (group.length === 0) continue;
        const label = `group ${position + 1}`;
        if (providerLost) {
          const notRun = group.map((entryId) => ({ entryId, status: 'failed', reason: 'not_run' } as const));
          yield* recordOutcomes(label, notRun);
          continue;
        }
        const isolateTurnFailures = yield* workflowStep<true | null>(step, `${label}: begin`, POLICIES.persistence, Effect.gen(function* () {
          yield* portStep(() => runtime.beginGroup(group));
          return true as const;
        }));
        const conversationStep = agentConversationStep(
          step, step.executionId, label, WIKI_AGENT_MAX_PINNED_TIMEOUT_MINUTES,
          (name, callback) => step.do(name, POLICIES.stage, callback),
        );
        const outcomes = yield* portStep((signal) => runAgentConversation<typeof wikiGroupAnswerSchema, WikiGenerationEntryOutcome[]>(conversationStep, {
          name: 'write',
          prompt: wikiGroupPrompt(group, ready.context),
          output: wikiGroupAnswerSchema,
          timeoutMinutes: ready.promptTimeoutMinutes,
          answerReturns: WIKI_ANSWER_RETURNS,
          gate: (answer, previous) => runPromise(gateGroup(answer, group, previous, ready, laneImages), { signal }),
          // A restarted conversation lost its reading, so it starts again with the full instructions.
          restartPrompt: (previous) => wikiGroupPrompt(
            previous.filter(outstanding).map(({ entryId }) => entryId),
            ready.context,
          ),
          clearConversation: () => runtime.clearTurn(),
          readBudget: () => runtime.readConversationBudget(),
        })).pipe(
          // A conversation that ended in an error settles what it committed; any other failure stops the lane.
          Effect.catch((error) => {
            // Shipped begin checkpoints are null and may have already skipped later groups.
            const failure = agentConversationFailure(error, isolateTurnFailures === true);
            if (failure === null) return Effect.fail(error);
            if (agentBudgetExhausted(error) && error.exhaustion === 'unreadable') runtime.reportWarning(error, 'conversation_budget');
            providerLost = failure === 'provider';
            return settleFailedGroup(label, group, failure);
          }),
        );
        yield* recordOutcomes(label, outcomes);
        if (!input.review) yield* publishSelections(label, outcomes);
      }

      const finished = yield* claimUsage('read usage');
      return {
        ...identity,
        status: 'completed',
        model: ready.model,
        sdkRevision: ready.sdkRevision,
        entries,
        // A step recorded by an earlier version replays its narrower usage.
        usage: finished === null || finished.usage === null ? null : readAgentModelUsage(finished.usage),
        startedAt: ready.startedAt,
        finishedAt: finished?.finishedAt ?? runtime.now(),
      } satisfies WikiGenerationLaneResult;
    });

    /** What the lane's Agent spent, or null when its usage cannot be read, which is reported. */
    function claimUsage(name: string) {
      return workflowStep(step, name, POLICIES.persistence, Effect.gen(function* () {
        return { usage: yield* portStep(() => runtime.claimUsage()), finishedAt: runtime.now() };
      })).pipe(
        // Usage is reporting only: the lane's outcome does not depend on it.
        Effect.catch((error) => Effect.sync(() => {
          runtime.reportWarning(error, 'model_usage');
          return null;
        })),
      );
    }

    const recordInterruption = Effect.fn('wiki-authoring.record-lane-interruption')(function* () {
      // The run's record must not wait on entries this lane will never settle.
      yield* workflowStep(step, 'record interruption', POLICIES.persistence, Effect.gen(function* () {
        yield* portStep(() => runtime.failPending({ runId: input.runId, lane: input.lane, reason: interruptionReason }));
        return null;
      })).pipe(
        // The original failure is what the Workflow reports; the lane's entries
        // stay pending for the scheduled reconciliation, which operators see here.
        Effect.catch((recordError) => Effect.sync(() => runtime.reportWarning(recordError, 'record_interruption'))),
      );
      // Turns the lane already ran were billed whether or not it completes.
      const spent = yield* claimUsage('read usage after interruption');
      runtime.observeInterruption({
        ...identity,
        reason: interruptionReason,
        entries,
        usage: spent === null || spent.usage === null ? null : readAgentModelUsage(spent.usage),
        startedAt,
        finishedAt: spent?.finishedAt ?? runtime.now(),
      });
    });

    const releaseAgent = workflowStep(step, 'release agent', POLICIES.persistence, Effect.gen(function* () {
      yield* portStep(() => runtime.release());
      return null;
    })).pipe(
      // A lost release is reported; the lane's outcome stands.
      Effect.catch((error) => Effect.sync(() => runtime.reportWarning(error, 'release'))),
    );

    return yield* runLane.pipe(
      // A throw in the lane's own code interrupts it too, and leaves as the bug it is.
      Effect.tapCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.void : recordInterruption())),
      Effect.ensuring(releaseAgent),
    );
  }));
}
