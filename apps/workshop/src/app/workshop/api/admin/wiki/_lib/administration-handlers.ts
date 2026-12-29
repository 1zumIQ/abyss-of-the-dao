import 'server-only';

import { parseWikiQueueQuery, parseWikiRunsQuery } from '@/app/workshop/_lib/wiki-query';
import { readWorkshopQuery } from '@/app/workshop/_lib/query';

import * as z from 'zod';

import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { wikiSourceEntry, type WikiSourceEntry } from '@daoyuan/wiki-authoring/agent/source';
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
  listWikiQueueWorks,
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
  wikiGenerationCommandSchema,
  wikiGenerationTotals,
  wikiQueueResponseSchema,
  wikiQueueWorksResponseSchema,
  wikiRegenerationResultSchema,
  wikiRunResponseSchema,
  wikiRunsResponseSchema,
  type WikiBulkCommand,
  type WikiBulkResult,
  type WikiBulkTarget,
  type WikiRunView,
} from '@daoyuan/workshop-administration/domain';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';

import { workshopPublisherAdminHttpError } from '../../_lib/http';
import { executeGenerationCommand, wikiGenerationCommandResponse, type GenerationCommands } from './generation-command';
import { createWikiAdministrationGuard } from './guard';
import type { WikiPublicationStart } from '#workshop/provider/wiki-publication';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type Release = Readonly<{ document: ReleaseDocument }>;
type ReleaseIdentity = Pick<WikiGenerationRunRow, 'packageId' | 'version'>;
type EntryName = Pick<WikiSourceEntry, 'name' | 'kind'>;

/** Entries one round of a filter-wide review mark changes. */
const REVIEW_ROUND = 200;
/** Entries one round of a filter-wide hide changes, each in its own transaction. */
const HIDE_ROUND = 50;
/** Release documents a page reads names from at once. */
const RELEASE_READ_CONCURRENCY = 4;

export type WikiAdministrationHandlerDependencies = GenerationCommands & Readonly<{
  environment: WorkshopEnvironment;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<string>;
  database: WorkshopDatabaseExecutor;
  loadRelease: (identity: ReleaseIdentity) => Promise<Release | null>;
  /** Asks for a publish run of the packages these entries belong to. It never rejects: its owner reports a failed start. */
  requestPublication: (entryIds: readonly string[]) => Promise<WikiPublicationStart>;
  now?: () => Date;
}>;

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
  const { database } = dependencies;
  const now = dependencies.now ?? (() => new Date());

  const guard = createWikiAdministrationGuard(dependencies);

  /** The names of these entries in their works' releases; an unreadable release leaves its names out. */
  const entryNames = Effect.fn('workshop.api.entry-names')(function* (
    request: Request,
    entries: readonly (ReleaseIdentity & Pick<WikiSourceEntry, 'entryId'>)[],
  ): Effect.fn.Return<ReadonlyMap<string, EntryName>, unknown> {
    const releases = new Map<string, { identity: ReleaseIdentity; entryIds: string[] }>();
    for (const { entryId, packageId, version } of entries) {
      const key = `${packageId}@${version}`;
      const group = releases.get(key);
      if (group) group.entryIds.push(entryId);
      else releases.set(key, { identity: { packageId, version }, entryIds: [entryId] });
    }
    const names = new Map<string, EntryName>();
    yield* Effect.forEach(releases.values(), ({ identity, entryIds }) => portStep(() => dependencies.loadRelease(identity)).pipe(
      Effect.catch((error) => Effect.sync(() => {
        reportWorkshopFailure(error, { boundary: 'http', subsystem: 'administration', operation: 'load_wiki_entry_names' }, request);
        return null;
      })),
      Effect.map((release) => {
        if (!release) return;
        for (const entryId of entryIds) {
          const source = wikiSourceEntry(release.document, workshopEntryId(entryId));
          if (source !== null) names.set(entryId, { name: source.name, kind: source.kind });
        }
      }),
    ), { concurrency: RELEASE_READ_CONCURRENCY, discard: true });
    return names;
  });

  function failedRuns(): Promise<number> {
    return database((connection) => countUnresolvedWikiGenerationFailures(
      connection, now(), WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
    ));
  }

  function prepareRegeneration(
    target: WikiBulkTarget,
    actorProfileId: string,
    apply: boolean,
  ): Promise<WikiGenerationOperationPlan<Extract<WikiBulkResult, { action: 'regenerate' }>>> {
    return runPromise(Effect.gen(function* () {
      const targets = target.type === 'entries'
        ? (yield* portStep(() => database((connection) => readWikiQueueEntries(connection, target.entries.map(({ entryId }) => entryId)))))
        : (yield* portStep(() => database((connection) => readWikiQueueTargets(connection, target.filter, 'any', WIKI_REGENERATE_MAX_ENTRIES + 1))));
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
            return {
              packageId, title, status: outcome.status,
              reason: outcome.status === 'unavailable' ? outcome.reason : null,
              ...wikiGenerationTotals(runs),
              runIds: runs.flatMap(({ runId }) => (runId === null ? [] : [runId])),
            };
          }),
        }),
      };
    }));
  }

  function bulk(command: WikiBulkCommand['data'], actorProfileId: string): Promise<WikiBulkResult> {
    return runPromise(Effect.gen(function* () {
      const { action, target } = command;
      if (action.type === 'regenerate') {
        return yield* portStep(() => executeGenerationCommand(
          dependencies,
          action.apply ? { id: command.operationId, actorProfileId, command: 'regenerate', input: target } : null,
          (stored) => wikiRegenerationResultSchema.parse(stored),
          () => prepareRegeneration(target, actorProfileId, action.apply),
        ));
      }

      const round = action.type === 'mark_reviewed' ? REVIEW_ROUND : HIDE_ROUND;
      let pairs: readonly Readonly<{ entryId: string; revisionId: string | null }>[];
      let more = false;
      if (target.type === 'entries') {
        pairs = target.entries;
      } else {
        const found = yield* portStep(() => database((connection) => readWikiQueueTargets(
          connection, target.filter, action.type === 'mark_reviewed' ? 'reviewable' : 'listed', round + 1,
        )));
        more = found.length > round;
        pairs = found.slice(0, round).map(({ entryId, headRevisionId }) => ({ entryId, revisionId: headRevisionId }));
      }

      if (action.type === 'mark_reviewed') {
        const revisionIds = pairs.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId]));
        const changed = yield* portStep(() => database((connection) => markWikiRevisionsReviewed(connection, { revisionIds, actorProfileId })));
        return { action: 'mark_reviewed', changed, unchanged: pairs.length - changed, remaining: more && changed > 0 };
      }

      const changed: string[] = [];
      for (const { entryId, revisionId } of pairs) {
        if (revisionId === null) continue;
        const outcome = yield* portStep(() => database((connection) => setWikiEntryVisibility(connection, {
          operationId: wikiBulkOperationId(command.operationId, entryId),
          entryId,
          base: revisionId,
          actorProfileId,
          visibility: 'hidden',
          reason: action.reason,
        })));
        if (outcome.status === 'selected') changed.push(entryId);
      }
      const publication = changed.length === 0
        ? 'none' as const
        : yield* portStep(() => dependencies.requestPublication(changed));
      return {
        action: 'hide',
        changed: changed.length,
        unchanged: pairs.length - changed.length,
        remaining: more && changed.length > 0,
        publication,
      };
    }));
  }

  return Object.freeze({
    /** One page of a queue with every queue's count, the filter options and the entries' names. */
    listQueue(request: Request): Promise<Response> {
      return runPromise(guard(request, 'list_wiki_queue', 'GET', () => Effect.gen(function* () {
        if (readWorkshopQuery(request, ['view'])?.get('view') === 'works') {
          const works = yield* portStep(() => database(listWikiQueueWorks));
          return workshopBrowserJsonResponse(wikiQueueWorksResponseSchema, {
            schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
            data: { works },
          }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
        }
        const query = parseWikiQueueQuery(request);
        if (query === null) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const [page, failed] = yield* Effect.all([portStep(() => database((connection) => listWikiQueue(connection, { ...query, limit: WIKI_ADMINISTRATION_PAGE_SIZE }))), portStep(() => failedRuns())], { concurrency: 'unbounded' });
        // The page names an entry by its page's title, so only the others need their release document.
        const names = yield* entryNames(request, page.items.filter(({ head }) => (head?.title ?? null) === null));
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
      })));
    },

    /** One round of a bulk action; a filter-wide review mark or hide repeats while `remaining`. */
    bulk(request: Request): Promise<Response> {
      return runPromise(guard(request, 'apply_wiki_bulk_action', 'POST', (actorProfileId) => Effect.gen(function* () {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const command = yield* parseWorkshopJson(request, wikiBulkCommandSchema);
        if (!command.ok) return workshopPublisherAdminHttpError(command.code);
        return workshopBrowserJsonResponse(wikiBulkResponseSchema, {
          schemaVersion: WIKI_ENTRY_ADMIN_SCHEMA_VERSION,
          data: (yield* portStep(() => bulk(command.value.data, actorProfileId))),
        }, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
      })));
    },

    listRuns(request: Request): Promise<Response> {
      return runPromise(guard(request, 'list_wiki_generation_runs', 'GET', () => Effect.gen(function* () {
        const query = parseWikiRunsQuery(request);
        if (query === null) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const [runs, counts, failed] = yield* Effect.all([portStep(() => database((connection) => listWikiGenerationRuns(connection, { ...query, limit: WIKI_ADMINISTRATION_PAGE_SIZE }))), portStep(() => database((connection) => countWikiQueues(connection))), portStep(() => failedRuns())], { concurrency: 'unbounded' });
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
      })));
    },

    getRun(request: Request, params: Promise<unknown>): Promise<Response> {
      return runPromise(guard(request, 'get_wiki_generation_run', 'GET', () => Effect.gen(function* () {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const parameters = yield* readWorkshopRouteParameters(params, runParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        const detail = yield* portStep(() => database((connection) => readWikiGenerationRun(connection, parameters.runId)));
        if (detail === null) return workshopPublisherAdminHttpError('NOT_FOUND');
        const names = yield* entryNames(request, detail.entries.map(({ entryId }) => ({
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
      })));
    },

    /** Plans or starts one work's run, as the request's actor. */
    generate(request: Request): Promise<Response> {
      return runPromise(guard(request, 'start_wiki_generation', 'POST', (actorProfileId) => Effect.gen(function* () {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const command = yield* parseWorkshopJson(request, wikiGenerationCommandSchema);
        if (!command.ok) return workshopPublisherAdminHttpError(command.code);
        const { rewrite, ...input } = command.value.data;
        return yield* portStep(() => wikiGenerationCommandResponse(request, dependencies,
          input.apply ? { actorProfileId, command: 'generate', input: command.value.data } : null,
          () => Promise.resolve({
            ...input,
            ...(rewrite === true ? { review: true } : {}),
            origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
          }),
        ));
      })));
    },

    /** Starts a run of a finished run's failed and refused entries, as the request's actor. */
    retryRun(request: Request, params: Promise<unknown>): Promise<Response> {
      return runPromise(guard(request, 'retry_wiki_generation_run', 'POST', (actorProfileId) => Effect.gen(function* () {
        if (!hasNoQueryParameters(request)) return workshopPublisherAdminHttpError('INVALID_REQUEST');
        const parameters = yield* readWorkshopRouteParameters(params, runParametersSchema);
        if (!parameters) return workshopPublisherAdminHttpError('NOT_FOUND');
        return yield* portStep(() => wikiGenerationCommandResponse(request, dependencies,
          { actorProfileId, command: 'retry', input: parameters },
          () => runPromise(Effect.gen(function* () {
            const failures = yield* portStep(() => database((connection) => readWikiGenerationRunFailures(connection, parameters.runId)));
            if (failures === null) return 'not_found';
            if (failures.status === 'running' || failures.entryIds.length === 0) return 'not_retryable';
            return {
              packageId: failures.packageId,
              entryIds: failures.entryIds,
              review: failures.rewrite,
              origin: { trigger: 'manual', actorProfileId, retryOfRunId: parameters.runId },
              apply: true,
            };
          })),
        ));
      })));
    },
  });
}
