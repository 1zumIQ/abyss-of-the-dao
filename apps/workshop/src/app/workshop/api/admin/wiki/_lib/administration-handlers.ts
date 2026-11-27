import 'server-only';

import { z } from 'zod';

import { WORKSHOP_RELEASE_ENTRY_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { isWorkshopEntityEntry, workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { setWikiEntryVisibility } from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  countUnresolvedWikiGenerationFailures,
  listWikiGenerationRuns,
  readWikiGenerationRun,
  readWikiGenerationRunFailures,
  type WikiGenerationRunRow,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import {
  countWikiQueues,
  listWikiQueue,
  markWikiRevisionsReviewed,
  readWikiQueueEntries,
  readWikiQueueTargets,
  wikiBulkOperationId,
} from '@daoyuan/wiki-authoring/server/wiki-queue';
import type { WikiGenerationOperationPlan } from '@daoyuan/wiki-authoring/server/generation-operation';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WIKI_ADMINISTRATION_PAGE_SIZE,
  WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
  WIKI_REGENERATE_MAX_ENTRIES,
  WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
  wikiAuthoringUuidSchema,
  wikiBulkCommandSchema,
  wikiBulkResponseSchema,
  wikiQueueQuerySchema,
  wikiQueueResponseSchema,
  wikiRegenerationResultSchema,
  wikiRunResponseSchema,
  wikiRunsQuerySchema,
  wikiRunsResponseSchema,
  type WikiBulkCommand,
  type WikiBulkResult,
  type WikiBulkTarget,
  type WikiQueueQuery,
  type WikiRunView,
} from '@daoyuan/workshop-administration/domain';
import { mapAndReportWorkshopHttpFailure, reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopBrowserMutationGuardResult } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../_lib/http';
import { executeGenerationCommand, wikiGenerationCommandResponse, type GenerationCommands } from './generation-command';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type Release = Readonly<{ document: ReleaseDocument }>;

/** Entries one round of a filter-wide review mark changes. */
const REVIEW_ROUND = 200;
/** Entries one round of a filter-wide hide changes, each in its own transaction. */
const HIDE_ROUND = 50;
/** Release documents a page reads names from at once. */
const RELEASE_READ_CONCURRENCY = 4;

export type WikiAdministrationHandlerDependencies = GenerationCommands & Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<void>;
  /** The profile of the request's actor, read after access was granted. */
  readActorProfileId: (request: Request, environment: WorkshopEnvironment) => Promise<string | null>;
  database: WorkshopDatabaseExecutor;
  loadRelease: (identity: Readonly<{ packageId: string; version: string }>) => Promise<Release | null>;
  /** Requests one publication run. It never rejects: a start that fails is reported by its owner. */
  requestPublication: () => Promise<'started' | 'unavailable' | 'failed'>;
  now?: () => Date;
}>;

function single(values: URLSearchParams, key: string): string | undefined | null {
  const all = values.getAll(key);
  if (all.length > 1) return null;
  return all[0];
}

function readQuery(request: Request, keys: readonly string[]): URLSearchParams | null {
  try {
    const values = new URL(request.url).searchParams;
    for (const key of values.keys()) if (!keys.includes(key)) return null;
    for (const key of keys) if (single(values, key) === null) return null;
    return values;
  } catch {
    return null;
  }
}

/** The queue page's query, or null for one it does not take. */
export function parseWikiQueueQuery(request: Request): WikiQueueQuery | null {
  const values = readQuery(request, ['queue', 'q', 'work', 'kind', 'model', 'cursorSortAt', 'cursorEntryId']);
  if (values === null) return null;
  const sortAt = values.get('cursorSortAt');
  const entryId = values.get('cursorEntryId');
  if ((sortAt === null) !== (entryId === null)) return null;
  const parsed = wikiQueueQuerySchema.safeParse({
    queue: values.get('queue') ?? undefined,
    search: values.get('q') ?? undefined,
    packageRecordId: values.get('work') ?? undefined,
    kind: values.get('kind') ?? undefined,
    model: values.get('model') ?? undefined,
    cursor: sortAt === null || entryId === null ? undefined : { sortAt, entryId },
  });
  return parsed.success ? parsed.data : null;
}

function parseWikiRunsQuery(request: Request) {
  const values = readQuery(request, ['q', 'status', 'by', 'cursorStartedAt', 'cursorRunId']);
  if (values === null) return null;
  const startedAt = values.get('cursorStartedAt');
  const runId = values.get('cursorRunId');
  if ((startedAt === null) !== (runId === null)) return null;
  const parsed = wikiRunsQuerySchema.safeParse({
    search: values.get('q') ?? undefined,
    status: values.get('status') ?? undefined,
    startedBy: values.get('by') ?? undefined,
    cursor: startedAt === null || runId === null ? undefined : { startedAt, runId },
  });
  return parsed.success ? parsed.data : null;
}

function releaseEntry(release: Release | null, entryId: string) {
  const entry = release?.document.entries[`${WORKSHOP_RELEASE_ENTRY_ID_PREFIX}${entryId}`];
  return entry !== undefined && isWorkshopEntityEntry(entry) ? entry : null;
}

function runView(run: WikiGenerationRunRow): WikiRunView {
  return {
    runId: run.runId,
    work: { packageRecordId: run.packageRecordId, packageId: run.packageId, title: run.title, version: run.version },
    trigger: run.trigger === 'manual'
      ? { type: 'manual', actor: run.actor, retryOfRunId: run.retryOfRunId }
      : { type: 'event', event: run.event },
    scope: run.scope,
    rewrite: run.rewrite,
    fallback: run.fallback,
    model: run.model,
    lanes: run.lanes,
    planned: run.planned,
    written: run.written,
    skipped: run.skipped,
    failed: run.failed,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    retried: run.retried,
  };
}

const runParametersSchema = z.strictObject({ runId: wikiAuthoringUuidSchema });

/**
 * The Wiki destination's reads and actions: the queues with their bulk
 * review mark, hide and regeneration, and the generation runs with their
 * outcomes and retry.
 */
export function createWikiAdministrationHttpHandlers(dependencies: WikiAdministrationHandlerDependencies) {
  const { environment, database } = dependencies;
  const now = dependencies.now ?? (() => new Date());

  async function guard(
    request: Request,
    operation: string,
    method: 'GET' | 'POST',
    run: () => Promise<Response>,
  ): Promise<Response> {
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopPublisherAdminHttpError('NOT_FOUND');
    }
    if (method === 'POST') {
      const boundary = dependencies.evaluateMutationRequest(request, environment);
      if (!boundary.ok) {
        return workshopPublisherAdminHttpError(
          boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
        );
      }
    }
    if (request.method !== method || (method === 'GET' && request.body !== null)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    try {
      await dependencies.requireAccess(request, environment);
      return await run();
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error, 'administration', operation, projectWorkshopPublisherAdminHttpError, request,
      );
    }
  }

  /** The names of these entries in their works' releases; an unreadable release leaves its names out. */
  async function entryNames(
    entries: readonly Readonly<{ entryId: string; packageId: string; version: string }>[],
  ): Promise<ReadonlyMap<string, Readonly<{ name: string; kind: WikiEntryKind | null }>>> {
    const releases = new Map<string, Readonly<{ packageId: string; version: string }>>();
    for (const { packageId, version } of entries) releases.set(`${packageId}@${version}`, { packageId, version });
    const loaded = new Map<string, Release | null>();
    const pending = [...releases.entries()];
    async function worker() {
      for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
        const [key, identity] = next;
        try {
          loaded.set(key, await dependencies.loadRelease(identity));
        } catch (error) {
          reportWorkshopFailure(error, { boundary: 'http', subsystem: 'administration', operation: 'load_wiki_entry_names' });
          loaded.set(key, null);
        }
      }
    }
    await Promise.all(Array.from({ length: RELEASE_READ_CONCURRENCY }, worker));
    const names = new Map<string, Readonly<{ name: string; kind: WikiEntryKind | null }>>();
    for (const { entryId, packageId, version } of entries) {
      const entry = releaseEntry(loaded.get(`${packageId}@${version}`) ?? null, entryId);
      if (entry !== null) names.set(entryId, { name: entry.content.displayName, kind: workshopEntryWikiKind(entry.type) });
    }
    return names;
  }

  function failedRuns(): Promise<number> {
    return database((connection) => countUnresolvedWikiGenerationFailures(
      connection, now(), WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
    ));
  }

  async function prepareRegeneration(
    target: WikiBulkTarget,
    actorProfileId: string,
    apply: boolean,
  ): Promise<WikiGenerationOperationPlan<Extract<WikiBulkResult, { action: 'regenerate' }>>> {
    const targets = target.type === 'entries'
      ? await database((connection) => readWikiQueueEntries(connection, target.entries.map(({ entryId }) => entryId)))
      : await database((connection) => readWikiQueueTargets(connection, target.filter, 'any', WIKI_REGENERATE_MAX_ENTRIES + 1));
    if (targets.length > WIKI_REGENERATE_MAX_ENTRIES) {
      return { requests: [], result: () => ({ action: 'regenerate', overflow: true, works: [] }) };
    }
    const works = new Map<string, { title: string; entryIds: string[] }>();
    for (const { entryId, packageId, title } of targets) {
      const work = works.get(packageId) ?? { title, entryIds: [] };
      work.entryIds.push(entryId);
      works.set(packageId, work);
    }
    const selectedWorks = [...works];
    return {
      requests: selectedWorks.map(([packageId, work]) => ({
        packageId,
        entryIds: work.entryIds,
        review: true,
        origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
        apply,
      })),
      result: (starts) => ({
        action: 'regenerate',
        overflow: false,
        works: starts.map((outcome, index) => {
          const [packageId, { title }] = selectedWorks[index]!;
          const runs = outcome.status === 'ready' ? outcome.runs : [];
          const kept = { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 };
          for (const run of runs) {
            for (const reason of Object.keys(kept) as (keyof typeof kept)[]) kept[reason] += run.kept[reason];
          }
          return {
            packageId, title, status: outcome.status,
            reason: outcome.status === 'unavailable' ? outcome.reason : null,
            entries: runs.reduce((total, run) => total + run.entries, 0),
            kept,
            lanes: runs.reduce((total, run) => total + run.lanes.length, 0),
            runIds: runs.flatMap(({ runId }) => (runId === null ? [] : [runId])),
          };
        }),
      }),
    };
  }

  async function bulk(command: WikiBulkCommand['data'], actorProfileId: string): Promise<WikiBulkResult> {
    const { action, target } = command;
    if (action.type === 'regenerate') {
      return executeGenerationCommand(
        dependencies,
        action.apply ? { id: command.operationId, actorProfileId, command: 'regenerate', input: target } : null,
        (stored) => wikiRegenerationResultSchema.parse(stored),
        () => prepareRegeneration(target, actorProfileId, action.apply),
      );
    }

    const round = action.type === 'mark_reviewed' ? REVIEW_ROUND : HIDE_ROUND;
    let pairs: readonly Readonly<{ entryId: string; revisionId: string | null }>[];
    let more = false;
    if (target.type === 'entries') {
      pairs = target.entries;
    } else {
      const found = await database((connection) => readWikiQueueTargets(
        connection, target.filter, action.type === 'mark_reviewed' ? 'reviewable' : 'listed', round + 1,
      ));
      more = found.length > round;
      pairs = found.slice(0, round).map(({ entryId, headRevisionId }) => ({ entryId, revisionId: headRevisionId }));
    }

    if (action.type === 'mark_reviewed') {
      const revisionIds = pairs.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId]));
      const changed = await database((connection) => markWikiRevisionsReviewed(connection, { revisionIds, actorProfileId }));
      return { action: 'mark_reviewed', changed, unchanged: pairs.length - changed, remaining: more && changed > 0 };
    }

    let changed = 0;
    for (const { entryId, revisionId } of pairs) {
      if (revisionId === null) continue;
      const outcome = await database((connection) => setWikiEntryVisibility(connection, {
        operationId: wikiBulkOperationId(command.operationId, entryId),
        entryId,
        base: revisionId,
        actorProfileId,
        visibility: 'hidden',
        reason: action.reason,
      }));
      if (outcome.status === 'selected') changed += 1;
    }
    const publication = changed === 0
      ? 'none' as const
      : await dependencies.requestPublication() === 'started' ? 'started' as const : 'not_started' as const;
    return {
      action: 'hide',
      changed,
      unchanged: pairs.length - changed,
      remaining: more && changed > 0,
      publication,
    };
  }

  return Object.freeze({
    /** One page of a queue with every queue's count, the filter options and the entries' names. */
    listQueue(request: Request): Promise<Response> {
      return guard(request, 'list_wiki_queue', 'GET', async () => {
        const query = parseWikiQueueQuery(request);
        if (query === null) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const [page, failed] = await Promise.all([
          database((connection) => listWikiQueue(connection, { ...query, limit: WIKI_ADMINISTRATION_PAGE_SIZE })),
          failedRuns(),
        ]);
        const names = await entryNames(page.items.map((item) => ({
          entryId: item.entryId, packageId: item.packageId, version: item.version,
        })));
        return workshopBrowserJsonResponse(wikiQueueResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            items: page.items.map((item) => ({
              entryId: item.entryId,
              kind: item.kind,
              name: names.get(item.entryId)?.name ?? null,
              work: {
                packageRecordId: item.packageRecordId,
                packageId: item.packageId,
                title: item.title,
                version: item.version,
              },
              head: item.head === null ? null : {
                ...item.head,
                writtenAt: item.head.writtenAt.toISOString(),
                reviewedAt: item.head.reviewedAt?.toISOString() ?? null,
              },
            })),
            total: page.total,
            counts: page.counts,
            failedRuns: failed,
            works: page.works,
            models: page.models,
            nextCursor: page.nextCursor,
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      });
    },

    /** One round of a bulk action; a filter-wide review mark or hide repeats while `remaining`. */
    bulk(request: Request): Promise<Response> {
      return guard(request, 'apply_wiki_bulk_action', 'POST', async () => {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const actorProfileId = await dependencies.readActorProfileId(request, environment);
        if (actorProfileId === null) return workshopPublisherAdminHttpError('FORBIDDEN');
        const command = await parseWorkshopJson(request, wikiBulkCommandSchema);
        if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
        return workshopBrowserJsonResponse(wikiBulkResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: await bulk(command.value.data, actorProfileId),
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      });
    },

    listRuns(request: Request): Promise<Response> {
      return guard(request, 'list_wiki_generation_runs', 'GET', async () => {
        const query = parseWikiRunsQuery(request);
        if (query === null) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const [runs, counts, failed] = await Promise.all([
          database((connection) => listWikiGenerationRuns(connection, { ...query, limit: WIKI_ADMINISTRATION_PAGE_SIZE })),
          database((connection) => countWikiQueues(connection)),
          failedRuns(),
        ]);
        return workshopBrowserJsonResponse(wikiRunsResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            items: runs.items.map(runView),
            total: runs.total,
            counts,
            failedRuns: failed,
            nextCursor: runs.nextCursor,
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      });
    },

    getRun(request: Request, params: Promise<unknown>): Promise<Response> {
      return guard(request, 'get_wiki_generation_run', 'GET', async () => {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const parameters = await readWorkshopRouteParameters(params, runParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const detail = await database((connection) => readWikiGenerationRun(connection, parameters.runId));
        if (detail === null) return workshopPublisherAdminHttpError('NOT_FOUND');
        const names = await entryNames(detail.entries.map(({ entryId }) => ({
          entryId, packageId: detail.run.packageId, version: detail.run.version,
        })));
        return workshopBrowserJsonResponse(wikiRunResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: {
            run: runView(detail.run),
            entries: detail.entries.map((entry) => ({
              entryId: entry.entryId,
              name: entry.title ?? names.get(entry.entryId)?.name ?? null,
              kind: names.get(entry.entryId)?.kind ?? null,
              outcome: entry.outcome,
              reason: entry.reason,
              problems: entry.problems,
              ...(entry.proposal === undefined ? {} : { proposal: entry.proposal }),
            })),
          },
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      });
    },

    /** Starts a run of a finished run's failed and refused entries, as the request's actor. */
    retryRun(request: Request, params: Promise<unknown>): Promise<Response> {
      return guard(request, 'retry_wiki_generation_run', 'POST', async () => {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const parameters = await readWorkshopRouteParameters(params, runParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const actorProfileId = await dependencies.readActorProfileId(request, environment);
        if (actorProfileId === null) return workshopPublisherAdminHttpError('FORBIDDEN');
        return wikiGenerationCommandResponse(request, dependencies,
          { actorProfileId, command: 'retry', input: parameters },
          async () => {
            const failures = await database((connection) => readWikiGenerationRunFailures(connection, parameters.runId));
            if (failures === null) return 'not_found';
            if (failures.status === 'running' || failures.entryIds.length === 0) return 'not_retryable';
            return {
              packageId: failures.packageId,
              entryIds: failures.entryIds,
              review: failures.rewrite,
              origin: { trigger: 'manual', actorProfileId, retryOfRunId: parameters.runId },
              apply: true,
            };
          },
        );
      });
    },
  });
}
