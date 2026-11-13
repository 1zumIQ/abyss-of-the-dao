import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiTakedownContract } from './contract';
import { publishedCatalogListsEntry, readPublishedCatalog } from './datasets';

/**
 * Takes one Workshop entry's retained bytes out of the Dataset namespace
 * without waiting for the retention window. The entry must already be out of
 * the selections: unpublished in the editor, or its package withdrawn or its
 * source release yanked. The run projects current selections first and then
 * deletes every superseded catalog that listed the entry, with the manifests,
 * documents, indexes and search only those catalogs reach. It fails, deleting
 * nothing, while the selections still publish the entry.
 *
 * The plan reports whether the public catalog lists the entry now. The run
 * itself decides, inside the sole-writer Workflow; its result is the
 * instance's output and its `wiki.publication_run` log line.
 */
export default defineOperation(wikiTakedownContract, async ({ target, package: packageId, entry: entryId, apply }, context) => {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = await context.steps.run('resolve-destination', () => wiki.destination(target, provision));
  const credentials = await context.steps.run('resolve-credentials', () => wiki.credentials(target, provision));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const published = await context.steps.run('read-published-catalog', () => readPublishedCatalog(client));
  const listed = await context.steps.run('read-entry-index', () => publishedCatalogListsEntry(client, published, entryId));
  const data = {
    target,
    namespaceId: destination.namespaceId,
    workflowName: destination.workflowName,
    entry: { packageId, entryId },
    catalog: published?.revision ?? null,
    /** The catalog in service lists the entry: the run removes nothing unless the selections no longer do. */
    listed,
  };
  if (!apply) return { status: 'passed', data: { ...data, applied: false } };

  const instanceId = await context.steps.run('start-takedown', () => (
    client.startWorkflow(destination.workflowName, wiki.workflowParams({ task: 'takedown', entry: { packageId, entryId } }))
  ));
  return { status: 'passed', data: { ...data, applied: true, takedown: { state: 'started', instanceId } } };
});
