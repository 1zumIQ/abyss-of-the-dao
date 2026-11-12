import 'server-only';

import { env } from 'cloudflare:workers';

import {
  readPublishedWorkshopEntryRevision,
  readPublishedWorkshopPackage,
  wikiPublicationWorkflowInputCodec,
  type WikiDatasetStore,
  type WikiPublicationTask,
} from '@daoyuan/wiki-authoring/publication';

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
 * Starts one run of the sole-writer Workflow. A failed start loses nothing:
 * selections stay in PostgreSQL and any later run publishes them.
 */
async function startWikiPublicationWorkflow(
  environment: Pick<WikiPublicationBindings, 'WIKI_PUBLICATION_WORKFLOW'>,
  task: WikiPublicationTask,
): Promise<string> {
  const instance = await environment.WIKI_PUBLICATION_WORKFLOW.create({
    params: wikiPublicationWorkflowInputCodec.encode({ task }),
  });
  return instance.id;
}

/**
 * The scheduled reconciliation: a publish run repairs a start that failed
 * after its selection committed, and a retention run removes expired keys.
 * Environments without the namespace have nothing to reconcile.
 */
export async function startScheduledWikiPublication(
  environment: WikiPublicationBindings,
): Promise<void> {
  if (environment.WIKI_DATASETS === undefined) return;
  await startWikiPublicationWorkflow(environment, 'publish');
  await startWikiPublicationWorkflow(environment, 'retain');
}

/**
 * Starts one publish run after a selection or a source's availability changed.
 * False means this environment has no namespace to publish to. A caller whose
 * start fails or is unavailable loses nothing: the scheduled run publishes
 * whatever is selected.
 */
export async function startWikiPublication(): Promise<boolean> {
  if (env.WIKI_DATASETS === undefined) return false;
  await startWikiPublicationWorkflow(env, 'publish');
  return true;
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
