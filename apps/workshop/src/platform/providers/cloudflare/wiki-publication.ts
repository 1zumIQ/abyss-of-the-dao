import 'server-only';

import { env } from 'cloudflare:workers';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WikiCatalogPointerService } from '@daoyuan/content/wiki-dataset';
import {
  createWikiCatalogPointerPort,
  readPublishedWorkshopEntryRevision,
  readPublishedWorkshopPackage,
  WIKI_PUBLICATION_MAX_PACKAGES,
  wikiPublicationWorkflowInputCodec,
  type WikiDatasetStore,
  type WikiPublishedDatasets,
  type WikiPublicationOrigin,
  type WikiPublicationWorkflowInput,
} from '@daoyuan/wiki-authoring/publication';
import { readWikiPackagesOfEntries } from '@daoyuan/wiki-authoring/server/publication-source';
import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { withWorkshopDb } from '@/platform/database';

import { reportPassBudgetEnded } from './scheduled-pass-budget';

type WikiPublicationBindings = Readonly<{
  WIKI_DATASETS?: KVNamespace;
  WIKI_CATALOG_POINTER?: unknown;
  WIKI_PUBLICATION_WORKFLOW: Workflow;
}>;

/** The Wiki Dataset namespace as the store publication writes. */
function createWikiDatasetStore(namespace: KVNamespace): WikiDatasetStore {
  return {
    get: (key) => namespace.get(key, 'text'),
    put: (key, value, { metadata }) => namespace.put(key, value, { metadata }),
    list: ({ prefix, cursor }) => runPromise(
      portStep(() => namespace.list({ prefix, ...(cursor === undefined ? {} : { cursor }) })).pipe(Effect.map((page) => ({
        keys: page.keys,
        ...(page.list_complete ? {} : { cursor: page.cursor }),
      }))),
    ),
    delete: (key) => namespace.delete(key),
  };
}

/**
 * What the Wiki publishes in this environment: its catalog pointer, over the
 * Wiki's binding, and the namespace. Null without either, which is an
 * environment that publishes nothing.
 */
export function wikiPublishedDatasets(
  environment: Pick<WikiPublicationBindings, 'WIKI_DATASETS' | 'WIKI_CATALOG_POINTER'>,
): WikiPublishedDatasets | null {
  const { WIKI_DATASETS: namespace, WIKI_CATALOG_POINTER: pointer } = environment;
  if (namespace === undefined || pointer === undefined) return null;
  return {
    store: createWikiDatasetStore(namespace),
    // The Wiki deploys independently, so its entrypoint has no app-source type.
    pointer: createWikiCatalogPointerPort(pointer as WikiCatalogPointerService),
  };
}

/**
 * `started`: one run of the sole-writer Workflow was created. `not_started`:
 * this environment has no namespace or Wiki catalog pointer to publish to, or the start failed,
 * was reported here, and the scheduled run publishes whatever is selected.
 */
export type WikiPublicationStart = 'started' | 'not_started';

/** Where each origin's request runs, and what its report can be correlated by. */
type WikiPublicationRequestContext = Pick<WorkshopFailureContext, 'boundary' | 'executionId' | 'workItemId'>;

/**
 * Creates one run of the publication Workflow. It is the only place Workshop
 * creates one, and it never throws: a start that fails loses nothing, because
 * selections stay in PostgreSQL and any later run publishes them, so the
 * failure is reported here and the caller goes on.
 */
function startWikiPublicationRun(
  environment: WikiPublicationBindings,
  input: WikiPublicationWorkflowInput,
  context: WikiPublicationRequestContext,
): Effect.Effect<WikiPublicationStart> {
  return Effect.suspend(() => {
    if (wikiPublishedDatasets(environment) === null) return Effect.succeed('not_started' as const);
    return portStep(() => environment.WIKI_PUBLICATION_WORKFLOW.create({
      params: wikiPublicationWorkflowInputCodec.encode(input),
    })).pipe(Effect.match({
      onSuccess: () => 'started' as const,
      onFailure: (error) => {
        reportWorkshopFailure(error, {
          // A requested run is repaired by the scheduled one; nothing repairs that one before its next turn.
          level: context.boundary === 'scheduled' ? 'error' : 'warning',
          subsystem: 'publication',
          operation: input.task === 'retain' ? 'start_wiki_retention' : 'start_wiki_publication',
          ...context,
        });
        return 'not_started' as const;
      },
    }));
  });
}

const REQUEST_BOUNDARY = Object.freeze({
  editor: 'http',
  generation: 'workflow',
  source_event: 'maintenance',
} as const satisfies Partial<Record<WikiPublicationOrigin, WorkshopFailureContext['boundary']>>);

/**
 * Asks for one publish run after a selection or a source's availability
 * changed. Every Workshop caller that commits such a change calls this, with
 * the IDs its own records carry and the packages whose selections the change
 * may have touched. Without them, or with more than a run names, the run
 * reads every package.
 */
export function requestWikiPublication(
  origin: keyof typeof REQUEST_BOUNDARY,
  correlation: Pick<WikiPublicationRequestContext, 'executionId' | 'workItemId'> = {},
  packageIds?: readonly string[],
): Promise<WikiPublicationStart> {
  const named = [...new Set(packageIds)];
  return runPromise(startWikiPublicationRun(
    env,
    {
      task: 'publish',
      origin,
      ...(named.length === 0 || named.length > WIKI_PUBLICATION_MAX_PACKAGES ? {} : { packageIds: named }),
    },
    { boundary: REQUEST_BOUNDARY[origin], ...correlation },
  ));
}

/**
 * Asks for one publish run after an editor changed these entries' selections.
 * A failed read of their packages asks for a run that reads every package.
 */
export function requestWikiEditorPublication(entryIds: readonly string[]): Promise<WikiPublicationStart> {
  return runPromise(portStep(() => withWorkshopDb((database) => readWikiPackagesOfEntries(database, entryIds))).pipe(
    Effect.catch((error) => Effect.sync(() => {
      // The run then reads every package, which includes these entries'.
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'http',
        subsystem: 'publication',
        operation: 'read_wiki_publication_packages',
      });
      return undefined;
    })),
    Effect.flatMap((packageIds) => portStep(() => requestWikiPublication('editor', {}, packageIds))),
  ));
}

const SCHEDULED_WIKI_PUBLICATION_RUNS = Object.freeze([
  { task: 'publish', origin: 'scheduled' },
  { task: 'retain' },
] as const satisfies readonly WikiPublicationWorkflowInput[]);

/**
 * The scheduled reconciliation: a publish run repairs a request that went
 * missing after its selection committed, and a retention run removes expired
 * keys. Environments without the namespace have nothing to reconcile. No run
 * starts after `budget`; the next two-hour pass starts both.
 */
export function startScheduledWikiPublication(
  environment: WikiPublicationBindings,
  budget: AbortSignal,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    for (const [index, input] of SCHEDULED_WIKI_PUBLICATION_RUNS.entries()) {
      if (budget.aborted) {
        reportPassBudgetEnded('wiki_publication', SCHEDULED_WIKI_PUBLICATION_RUNS.length - index);
        return;
      }
      yield* startWikiPublicationRun(environment, input, { boundary: 'scheduled' });
    }
  }));
}

/**
 * The document revision the public catalog shows for a Workshop entry: null
 * when it shows none, undefined when this environment publishes nothing.
 */
export function readPublishedWikiEntryRevision(
  entry: Readonly<{ packageId: string; entryId: string }>,
): Promise<string | null | undefined> {
  return runPromise(portStep(() => {
    const published = wikiPublishedDatasets(env);
    return published === null ? undefined : readPublishedWorkshopEntryRevision(published, entry);
  }));
}

/**
 * The entries the Wiki serves of this package now, or null when it does not
 * list the package or this environment publishes nothing.
 */
export function readWikiPackagePublication(
  packageId: string,
): ReturnType<typeof readPublishedWorkshopPackage> {
  return runPromise(portStep(() => {
    const published = wikiPublishedDatasets(env);
    return published === null ? null : readPublishedWorkshopPackage(published, packageId);
  }));
}
