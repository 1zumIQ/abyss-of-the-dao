import 'server-only';

import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  agentConversationFailure,
  runAgentConversation,
  type AgentAnswerVerdict,
  type AgentConversationStep,
} from '@daoyuan/agent-runtime/conversation';
import type { AgentDuration } from '@daoyuan/agent-runtime/model-retry';
import {
  agentModelId,
  type AgentProvider,
  type AgentSettings,
  type AgentSettingsRows,
} from '@daoyuan/agent-runtime/settings';
import type { AgentWorkspaceFile } from '@daoyuan/agent-runtime/workspace';
import type { ManagedImage } from '@daoyuan/content/images';
import type { WikiEntryCitation } from '@daoyuan/content/wiki-dataset';
import type { WikiEntryContent } from '@daoyuan/content/wiki-dataset/entry-content';
import {
  WORKSHOP_RELEASE_ENTRY_ID_PREFIX,
  WORKSHOP_UUID_PATTERN,
} from '@daoyuan/content/workshop-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { isWorkshopEntityEntry } from '@daoyuan/domain/entry-content/facts';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';

import type { WikiGeneratedRevisionOutcome, WikiRevisionRejection } from '../server/entry-revisions';
import type {
  WikiGenerationEntrySettlement,
  WikiGenerationRunOrigin,
  WikiGenerationRunRecord,
} from '../server/generation-runs';
import type { WikiGenerationTargets } from '../server/generation-source';
import type { WikiAutomaticSelectionRefusal } from '../server/release-source';
import { wikiReferenceVersionFor, type WikiReferenceIndex } from './references';
import type { WikiSdkManifestV1 } from './sdk';
import { WIKI_AGENT_MAX_PROMPT_TIMEOUT_MINUTES, wikiAgentSettingsPolicy } from './settings';
import { wikiGenerationSource, wikiSourceMaterials, type WikiGenerationSource } from './source';
import {
  checkWikiGroupAnswer,
  wikiGroupAnswerSchema,
  wikiGroupProblemLines,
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

/** The most entries one Agent writes in one conversation (the design's m). */
export const WIKI_GENERATION_GROUP_SIZE = 12;
/** The most Agents that work on one package at a time (the design's n). */
export const WIKI_GENERATION_MAX_AGENTS = 4;

/**
 * Deals a run's entries to its lanes: groups of at most
 * `WIKI_GENERATION_GROUP_SIZE` in release order, group `i` to lane
 * `i mod lanes`. The allocation is fixed when the run starts, so the lanes
 * need no coordinator.
 */
export function allocateWikiGenerationLanes(entryIds: readonly string[]): string[][][] {
  const groups: string[][] = [];
  for (let start = 0; start < entryIds.length; start += WIKI_GENERATION_GROUP_SIZE) {
    groups.push(entryIds.slice(start, start + WIKI_GENERATION_GROUP_SIZE));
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
export const wikiGenerationWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    runId: uuidSchema,
    lane: z.number().int().min(0).max(WIKI_GENERATION_MAX_AGENTS - 1),
    packageId: packageIdSchemaV1,
    releaseId: uuidSchema,
    version: z.string().min(1),
    /** The operator who started the run; null for an automatic one. */
    actorProfileId: uuidSchema.nullable(),
    groups: z.array(z.array(uuidSchema).min(1).max(WIKI_GENERATION_GROUP_SIZE)).min(1),
    /** Whether the run may replace Agent pages written from its own release; absent before it existed. */
    rewrite: z.boolean().default(false),
  }),
});

export type WikiGenerationWorkflowInput = ReturnType<typeof wikiGenerationWorkflowInputCodec.encode>['data'];

/**
 * The revision ID of an entry's result in a run. It is derived, so a replayed
 * check step finds the revision an earlier attempt committed, and a new run
 * is a new operation.
 */
export function wikiGenerationOperationId(runId: string, entryId: string): string {
  const bytes = createHash('sha256').update(`wiki-generation:${runId}:${entryId}`).digest().subarray(0, 16);
  // A version 8 (custom) UUID of the RFC 9562 variant.
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// --- Starting a run ---

export type WikiGenerationRequest = Readonly<{
  packageId: string;
  /** Only these entries of the release; by default every entry the automatic rule would write. */
  entryIds?: readonly string[];
  /**
   * Also rewrite listed Agent pages that were written from the run's own
   * release, which the automatic rule otherwise keeps. Human and hidden pages
   * are kept whatever the request says.
   */
  rewrite?: boolean;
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
  /** Entries of the release it leaves alone, by the automatic rule's reason. */
  kept: Readonly<Record<WikiAutomaticSelectionRefusal, number>>;
  /** Null when nothing was started: a plan, or a release with nothing to write. */
  runId: string | null;
  lanes: readonly Readonly<{ lane: number; groups: number; entries: number; workflowRunId: string | null }>[];
}>;

export type WikiGenerationStart =
  | Readonly<{ status: 'unavailable'; reason: WikiGenerationUnavailable; problems: readonly string[] }>
  | Readonly<{ status: 'not_found' }>
  | Readonly<{
    status: 'ready';
    packageId: string;
    model: string;
    sdkRevision: string;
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
  /** Records a run and its entries; called before its first lane starts. */
  recordRun(record: WikiGenerationRunRecord): Promise<void>;
  /** Fails the entries of a lane whose Workflow did not start. */
  failLane(input: Readonly<{ runId: string; lane: number; reason: string }>): Promise<void>;
  /** Hands a lane's Agent the run's settings and starts its Workflow; returns the Workflow run ID. */
  startLane(input: WikiGenerationWorkflowInput, settings: AgentSettings): Promise<string>;
}>;

/**
 * Plans, and with `apply` starts, the generation runs of a package: one for
 * its highest available release and one for each older release a yank
 * fallback writes from. It fixes the model and the SDK commit for all of them
 * and writes only the entries the automatic rule would select a result for,
 * so a rerun costs nothing for entries that already have a current document.
 * The allocation's Agent limit holds per run.
 */
export async function startWikiGeneration(
  request: WikiGenerationRequest,
  runtime: WikiGenerationStartRuntime,
): Promise<WikiGenerationStart> {
  const unavailable = (reason: WikiGenerationUnavailable, problems: readonly string[] = []) => (
    { status: 'unavailable', reason, problems } as const
  );
  if (!(await runtime.enabled(request.packageId))) return unavailable('disabled');
  const decoded = wikiAgentSettingsPolicy.decode(await runtime.readSettings());
  if (decoded.kind === 'unconfigured') return unavailable('unconfigured');
  if (decoded.kind === 'invalid') return unavailable('settings_invalid', decoded.problems);
  const { settings } = decoded;
  if (!(await runtime.credentialAvailable(settings.provider))) return unavailable('credential_missing');
  if (await runtime.readSdkManifest(settings.sdkRevision) === null) return unavailable('sdk_unavailable');

  const targets = await runtime.readTargets(request.packageId);
  if (targets === null) return { status: 'not_found' };
  const wanted = request.entryIds === undefined ? null : new Set(request.entryIds);
  const rewrite = request.rewrite === true;
  const actorProfileId = request.origin.trigger === 'manual' ? request.origin.actorProfileId : null;
  const runs: WikiGenerationRunPlan[] = [];
  for (const release of targets.withdrawn ? [] : targets.releases) {
    const candidates = release.entries.filter(({ entryId }) => wanted === null || wanted.has(entryId));
    // A rewrite lets go of listed Agent pages its own release wrote; every other refusal stands.
    const refusalOf = (entry: (typeof candidates)[number]) => (
      rewrite && entry.refusal === 'newer_source' && entry.headFromRelease ? null : entry.refusal
    );
    const kept = { human: 0, hidden: 0, newer_source: 0 };
    const skipped: { entryId: string; reason: WikiAutomaticSelectionRefusal }[] = [];
    for (const entry of candidates) {
      const refusal = refusalOf(entry);
      if (refusal === null) continue;
      kept[refusal] += 1;
      skipped.push({ entryId: entry.entryId, reason: refusal });
    }
    const allocation = allocateWikiGenerationLanes(
      candidates.filter((entry) => refusalOf(entry) === null).map(({ entryId }) => entryId),
    );
    const runId = request.apply && allocation.length > 0 ? runtime.newRunId() : null;
    if (runId !== null) {
      await runtime.recordRun({
        runId,
        releaseId: release.releaseId,
        origin: request.origin,
        scope: wanted === null ? 'release' : 'entries',
        rewrite,
        fallback: release.fallback,
        model: agentModelId(settings),
        sdkRevision: settings.sdkRevision,
        lanes: allocation.map((groups) => groups.flat()),
        skipped,
      });
    }
    const lanes: WikiGenerationRunPlan['lanes'][number][] = [];
    for (const [lane, groups] of allocation.entries()) {
      let workflowRunId: string | null = null;
      if (runId !== null) {
        try {
          workflowRunId = await runtime.startLane({
            runId,
            lane,
            packageId: targets.packageId,
            releaseId: release.releaseId,
            version: release.version,
            actorProfileId,
            groups,
            rewrite,
          }, settings);
        } catch (error) {
          // The recorded run must not wait on a lane that never started.
          await runtime.failLane({ runId, lane, reason: 'not_started' });
          throw error;
        }
      }
      lanes.push({ lane, groups: groups.length, entries: groups.flat().length, workflowRunId });
    }
    runs.push({
      release: { releaseId: release.releaseId, version: release.version },
      fallback: release.fallback,
      entries: allocation.flat(2).length,
      kept,
      runId,
      lanes,
    });
  }
  return {
    status: 'ready',
    packageId: targets.packageId,
    model: agentModelId(settings),
    sdkRevision: settings.sdkRevision,
    runs,
  };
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
export type WikiGenerationUsage = Readonly<{ inputTokens: number; outputTokens: number; modelSteps: number }>;

type ReleaseIdentity = Readonly<{ packageId: string; version: string }>;

/**
 * The App's side of a lane: the release's frozen source and images, the
 * published Wiki SDK, the lane's Agent, the selection transaction and the
 * publication start.
 */
export type WikiGenerationLaneRuntime = Readonly<{
  /** The settings the run fixed when it started; null when the lane's Agent holds none. */
  readSettings(): Promise<AgentSettings | null>;
  /** The release as the current Registry offers it; null when it offers none. */
  loadRelease(release: ReleaseIdentity): Promise<Parameters<typeof wikiGenerationSource>[0] | null>;
  /** The reference index of a published SDK commit; null when that commit is unavailable. */
  readReferenceIndex(sdkRevision: string): Promise<WikiReferenceIndex | null>;
  /**
   * Prepares one batch of the release's entry images. `images` is complete at
   * `pending` zero, by entry ID; null when the Registry offers no such release.
   */
  prepareImages(release: ReleaseIdentity): Promise<Readonly<{
    pending: number;
    created: number;
    images: Readonly<Record<string, readonly ManagedImage[]>>;
  }> | null>;
  /** Seeds the Agent's workspace and sandbox. `false` when this environment runs no containers. */
  prepareAgent(input: WikiSummaryAgentPreparation): Promise<boolean>;
  /** Clears the conversation and names the entries the next turn writes. */
  beginGroup(entryIds: readonly string[]): Promise<void>;
  /** Clears a failed turn's conversation, keeping the workspace and settings. */
  clearTurn(): Promise<void>;
  readCommitted(operationIds: readonly string[]): Promise<readonly string[]>;
  select(input: Readonly<{
    operationId: string;
    entryId: string;
    releaseId: string;
    content: WikiEntryContent;
    images: readonly ManagedImage[];
    related: readonly WikiEntryCitation[];
    model: string;
    writingRuleRevision: string;
    actorProfileId: string | null;
    /** Whether the result may replace a listed Agent page written from the same release. */
    rewrite: boolean;
  }>): Promise<WikiGeneratedRevisionOutcome>;
  /** Starts one publication run. A failed start loses nothing, so it never throws. */
  startPublication(): Promise<void>;
  readUsage(): Promise<WikiGenerationUsage>;
  /** Records what the lane came to for some of its entries; a replay changes nothing it recorded. */
  settle(runId: string, outcomes: readonly WikiGenerationEntrySettlement[]): Promise<void>;
  /** Fails the entries the lane left unrecorded, for a lane that could not run or stopped. */
  failPending(input: Readonly<{ runId: string; lane: number; reason: string }>): Promise<void>;
  /** Releases the Agent, its workspace and its sandbox. */
  release(): Promise<void>;
  now(): number;
}>;

export type WikiGenerationEntryOutcome = Readonly<{ entryId: string } & (
  | { status: 'selected'; revisionId: string }
  /** The automatic rule kept the head; the result was discarded. */
  | { status: 'superseded'; reason: WikiAutomaticSelectionRefusal }
  /** The answer never passed the check. */
  | { status: 'refused'; problems: readonly string[] }
  | {
    status: 'failed';
    reason:
      | WikiRevisionRejection
      | 'not_found'
      /** The group's turn ran out of time, gave no usable answer or lost its provider. */
      | 'timeout' | 'unusable_answer' | 'provider'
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
  | Readonly<{ status: 'unavailable'; reason: 'settings_missing' | 'sdk_unavailable' | 'sandbox_unavailable' }>
  | Readonly<{
    status: 'completed';
    model: string;
    sdkRevision: string;
    entries: readonly WikiGenerationEntryOutcome[];
    usage: WikiGenerationUsage;
    /** Wall time of the lane, which is also how long its sandbox ran. */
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
 * Runs one lane: prepares its Agent with the release's frozen source, then
 * holds one gated conversation per group. The gate checks each document and
 * selects the ones that pass in their own transactions, so they are published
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

  /** Which of a group's operations committed, for a group whose conversation ended in an error. */
  async function settleFailedGroup(
    label: string,
    group: readonly string[],
    reason: 'timeout' | 'unusable_answer' | 'provider',
  ): Promise<WikiGenerationEntryOutcome[]> {
    const committed = new Set(await step.do(`${label}: settle`, POLICIES.persistence, async () => (
      [...await runtime.readCommitted(group.map((entryId) => wikiGenerationOperationId(input.runId, entryId)))]
    )));
    return group.map((entryId) => {
      const revisionId = wikiGenerationOperationId(input.runId, entryId);
      return committed.has(revisionId)
        ? { entryId, status: 'selected', revisionId }
        : { entryId, status: 'failed', reason };
    });
  }

  async function gateGroup(
    answer: WikiGroupAnswer,
    group: readonly string[],
    prepared: Prepared,
    images: Readonly<Record<string, readonly ManagedImage[]>>,
  ): Promise<AgentAnswerVerdict<WikiGenerationEntryOutcome[]>> {
    const index = await runtime.readReferenceIndex(prepared.sdkRevision);
    if (index === null) throw new Error(`The Wiki SDK commit ${prepared.sdkRevision} is no longer available`);
    const committed = new Set(await runtime.readCommitted(
      group.map((entryId) => wikiGenerationOperationId(input.runId, entryId)),
    ));
    const check = checkWikiGroupAnswer(answer, group, prepared.context, index);
    let releaseDocument: ReturnType<WikiGenerationLaneRuntime['loadRelease']> | undefined;
    const outcomes: WikiGenerationEntryOutcome[] = [];
    const returned = new Map<string, readonly string[]>();
    for (const entryId of group) {
      const operationId = wikiGenerationOperationId(input.runId, entryId);
      const accepted = check.accepted.get(entryId);
      if (committed.has(operationId)) {
        // An earlier round selected it; whatever this answer says of it changes nothing.
        outcomes.push({ entryId, status: 'selected', revisionId: operationId });
      } else if (accepted === undefined) {
        const problems = (check.refused.get(entryId) ?? []).slice(0, RETURNED_PROBLEMS_PER_ENTRY);
        returned.set(entryId, problems);
        outcomes.push({ entryId, status: 'refused', problems });
      } else {
        const document = await (releaseDocument ??= runtime.loadRelease(release));
        const source = document?.entries[`${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${entryId}`];
        if (source === undefined || !isWorkshopEntityEntry(source)) {
          outcomes.push({ entryId, status: 'failed', reason: 'not_found' });
          continue;
        }
        const outcome = await runtime.select({
          operationId,
          entryId,
          releaseId: input.releaseId,
          content: { ...accepted.content, body: source.content.worldbook.content },
          images: images[entryId] ?? [],
          related: accepted.related,
          model: prepared.model,
          writingRuleRevision: prepared.sdkRevision,
          actorProfileId: input.actorProfileId,
          rewrite: input.rewrite,
        });
        outcomes.push(outcome.status === 'selected'
          ? { entryId, status: 'selected', revisionId: outcome.revision.revisionId }
          : outcome.status === 'superseded'
            ? { entryId, status: 'superseded', reason: outcome.reason }
            : { entryId, status: 'failed', reason: outcome.status === 'not_found' ? 'not_found' : outcome.reason });
      }
    }
    return returned.size === 0
      ? { accepted: outcomes }
      : { returned: wikiGroupProblemLines(returned, prepared.context), failure: outcomes };
  }

  /** Records what some of the lane's entries came to, as soon as they are known. */
  async function record(label: string, outcomes: readonly WikiGenerationEntryOutcome[]): Promise<void> {
    if (outcomes.length === 0) return;
    await step.do(`${label}: record`, POLICIES.persistence, async () => {
      await runtime.settle(input.runId, outcomes);
      return null;
    });
  }

  try {
    const prepared = await step.do('prepare agent', POLICIES.prepare, async () => {
      const settings = await runtime.readSettings();
      if (settings === null) return { status: 'unavailable', reason: 'settings_missing' } as const;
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
        startedAt: runtime.now(),
      } satisfies Prepared;
    });
    if (prepared.status === 'unavailable') {
      await step.do('record unavailable', POLICIES.persistence, async () => {
        await runtime.failPending({ runId: input.runId, lane: input.lane, reason: prepared.reason });
        return null;
      });
      return { ...identity, status: 'unavailable', reason: prepared.reason };
    }

    let images: Readonly<Record<string, readonly ManagedImage[]>> | null = null;
    for (let round = 1; images === null; round += 1) {
      const batch = await step.do(`prepare images ${round}`, POLICIES.stage, async () => {
        const preparation = await runtime.prepareImages(release);
        if (preparation === null) throw new Error(`Release ${input.version} of ${input.packageId} is not available`);
        return {
          pending: preparation.pending,
          created: preparation.created,
          // Only this lane's entries: a step result stays small whatever the release holds.
          images: preparation.pending > 0
            ? null
            : Object.fromEntries(laneEntryIds.map((entryId) => [entryId, preparation.images[entryId] ?? []])),
        };
      });
      if (batch.images !== null) {
        images = batch.images;
      } else if (batch.created === 0 || round >= IMAGE_PREPARATION_ROUNDS) {
        throw new Error(`${batch.pending} images of ${input.packageId} ${input.version} stay unprepared`);
      }
    }
    const laneImages = images;

    const entries: WikiGenerationEntryOutcome[] = [];
    let providerLost = false;
    for (const [position, group] of input.groups.entries()) {
      const label = `group ${position + 1}`;
      if (providerLost) {
        const notRun = group.map((entryId) => ({ entryId, status: 'failed', reason: 'not_run' } as const));
        entries.push(...notRun);
        await record(label, notRun);
        continue;
      }
      await step.do(`${label}: begin`, POLICIES.persistence, async () => {
        await runtime.beginGroup(group);
        return null;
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
          gate: (answer) => gateGroup(answer, group, prepared, laneImages),
          clearConversation: () => runtime.clearTurn(),
        });
      } catch (error) {
        const failure = agentConversationFailure(error);
        if (failure === null) throw error;
        outcomes = await settleFailedGroup(label, group, failure);
        // A provider that failed a turn past its retries will fail the next group the same way.
        providerLost = failure === 'provider';
      }
      entries.push(...outcomes);
      await record(label, outcomes);
      // One run publishes whatever the group selected; with nothing new it changes nothing.
      await step.do(`${label}: publish`, POLICIES.persistence, async () => {
        await runtime.startPublication();
        return null;
      });
    }

    const finished = await step.do('read usage', POLICIES.persistence, async () => (
      { usage: await runtime.readUsage(), finishedAt: runtime.now() }
    ));
    return {
      ...identity,
      status: 'completed',
      model: prepared.model,
      sdkRevision: prepared.sdkRevision,
      entries,
      usage: finished.usage,
      startedAt: prepared.startedAt,
      finishedAt: finished.finishedAt,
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
    });
  }
}
