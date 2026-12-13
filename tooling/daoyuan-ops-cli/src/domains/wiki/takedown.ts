import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiTakedownContract } from './contract';
import { publishedCatalogListsEntry, readPublishedCatalog } from './datasets';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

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
export default defineOperation(wikiTakedownContract, Effect.fn('ops-cli.wiki.takedown')(function* ({ target, package: packageId, entry: entryId, apply }, context) {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = yield* step(context, 'resolve-destination', portStep(() => wiki.destination(target, provision)));
  const credentials = yield* step(context, 'resolve-credentials', portStep(() => wiki.credentials(target, provision)));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const published = yield* step(context, 'read-published-catalog', readPublishedCatalog(client));
  const listed = yield* step(context, 'read-entry-index', publishedCatalogListsEntry(client, published, entryId));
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

  const instanceId = yield* step(context, 'start-takedown', Effect.suspend(() => (
    client.startWorkflow(destination.workflowName, wiki.workflowParams({ task: 'takedown', entry: { packageId, entryId } }))
  )));
  return { status: 'passed', data: { ...data, applied: true, takedown: { state: 'started', instanceId } } };
}));
