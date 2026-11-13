import 'server-only';

import { env } from 'cloudflare:workers';

import {
  readPublishedWorkshopEntryRevision,
  readPublishedWorkshopPackage,
  wikiPublicationWorkflowInputCodec,
  type WikiDatasetStore,
  type WikiPublicationOrigin,
  type WikiPublicationWorkflowInput,
} from '@daoyuan/wiki-authoring/publication';
import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

type WikiPublicationBindings = Readonly<{
  WIKI_DATASETS?: KVNamespace;
  WIKI_PUBLICATION_WORKFLOW: Workflow;
}>;

/** The Wiki Dataset namespace as the store publication writes. */
export function createWikiDatasetStore(namespace: KVNamespace): WikiDatasetStore {
  return {
    get: (key) => namespace.get(key, 'text'),
    put: (key, value, { metadata }) => namespace.put(key, value, { metadata }),
    list: async ({ prefix, cursor }) => {
      const page = await namespace.list({ prefix, ...(cursor === undefined ? {} : { cursor }) });
      return {
        keys: page.keys,
        ...(page.list_complete ? {} : { cursor: page.cursor }),
      };
    },
    delete: (key) => namespace.delete(key),
  };
}

/**
 * `started`: one run of the sole-writer Workflow was created. `unavailable`:
 * this environment has no namespace to publish to. `failed`: the start was
 * reported and the scheduled run publishes whatever is selected.
 */
export type WikiPublicationStart = 'started' | 'unavailable' | 'failed';

/** Where each origin's request runs, and what its report can be correlated by. */
type WikiPublicationRequestContext = Pick<WorkshopFailureContext, 'boundary' | 'executionId' | 'workItemId'>;

/**
 * Creates one run of the publication Workflow. It is the only place Workshop
 * creates one, and it never throws: a start that fails loses nothing, because
 * selections stay in PostgreSQL and any later run publishes them, so the
 * failure is reported here and the caller goes on.
 */
async function startWikiPublicationRun(
  environment: WikiPublicationBindings,
  input: WikiPublicationWorkflowInput,
  context: WikiPublicationRequestContext,
): Promise<WikiPublicationStart> {
  if (environment.WIKI_DATASETS === undefined) return 'unavailable';
  try {
    await environment.WIKI_PUBLICATION_WORKFLOW.create({
      params: wikiPublicationWorkflowInputCodec.encode(input),
    });
    return 'started';
  } catch (error) {
    reportWorkshopFailure(error, {
      // A requested run is repaired by the scheduled one; nothing repairs that one before its next turn.
      level: context.boundary === 'scheduled' ? 'error' : 'warning',
      subsystem: 'publication',
      operation: input.task === 'retain' ? 'start_wiki_retention' : 'start_wiki_publication',
      ...context,
    });
    return 'failed';
  }
}

const REQUEST_BOUNDARY = Object.freeze({
  editor: 'http',
  generation: 'workflow',
  source_event: 'maintenance',
} as const satisfies Partial<Record<WikiPublicationOrigin, WorkshopFailureContext['boundary']>>);

/**
 * Asks for one publish run after a selection or a source's availability
 * changed. Every Workshop caller that commits such a change calls this, with
 * the IDs its own records carry.
 */
export function requestWikiPublication(
  origin: keyof typeof REQUEST_BOUNDARY,
  correlation: Pick<WikiPublicationRequestContext, 'executionId' | 'workItemId'> = {},
): Promise<WikiPublicationStart> {
  return startWikiPublicationRun(
    env,
    { task: 'publish', origin },
    { boundary: REQUEST_BOUNDARY[origin], ...correlation },
  );
}

/**
 * The scheduled reconciliation: a publish run repairs a request that went
 * missing after its selection committed, and a retention run removes expired
 * keys. Environments without the namespace have nothing to reconcile.
 */
export async function startScheduledWikiPublication(
  environment: WikiPublicationBindings,
): Promise<void> {
  await startWikiPublicationRun(environment, { task: 'publish', origin: 'scheduled' }, { boundary: 'scheduled' });
  await startWikiPublicationRun(environment, { task: 'retain' }, { boundary: 'scheduled' });
}

/**
 * The document revision the public catalog shows for a Workshop entry: null
 * when it shows none, undefined when this environment has no namespace.
 */
export async function readPublishedWikiEntryRevision(
  entry: Readonly<{ packageId: string; entryId: string }>,
): Promise<string | null | undefined> {
  return env.WIKI_DATASETS === undefined
    ? undefined
    : readPublishedWorkshopEntryRevision(createWikiDatasetStore(env.WIKI_DATASETS), entry);
}

/**
 * The entries the Wiki serves of this package now, or null when it does not
 * list the package. An environment without the namespace publishes nothing.
 */
export async function readWikiPackagePublication(
  packageId: string,
): ReturnType<typeof readPublishedWorkshopPackage> {
  return env.WIKI_DATASETS === undefined
    ? null
    : readPublishedWorkshopPackage(createWikiDatasetStore(env.WIKI_DATASETS), packageId);
}
