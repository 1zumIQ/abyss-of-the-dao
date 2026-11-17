import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiPublishContract } from './contract';
import {
  planDatasets,
  publishedKeys,
  readPublishedCatalog,
  reusableKeys,
  totalBytes,
  uniqueResources,
  unproducedSelections,
} from './datasets';

/** A reused key outside the published catalog must outlive the window by this long, which covers the run and its publication. */
const REUSE_MARGIN_MS = 24 * 60 * 60 * 1_000;

type SelectionOutcome = 'selected' | 'unchanged' | 'conflict';

/**
 * Publishes the builtin Datasets of this checkout. It uploads every immutable
 * resource the namespace lacks, then selects each new or changed manifest in
 * its own conditional transaction, then starts one run of the publication
 * Workflow, which only references what was uploaded. A conflict stops before
 * publication; a failed start leaves the selections saved for the next run.
 *
 * The run is started whenever the public catalog does not carry the
 * fingerprint of the current selections, so the command also publishes a
 * pending Workshop selection and re-projects after a deployment that changed
 * the projection format, with nothing to upload or select.
 */
export default defineOperation(wikiPublishContract, async ({ target, apply }, context) => {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = await context.steps.run('resolve-destination', () => wiki.destination(target, provision));
  const produced = await context.steps.run('produce-datasets', () => wiki.produce(provision));
  const database = await context.steps.run('resolve-database', () => wiki.database(target, provision));
  const selections = await context.steps.run('read-selections', () => wiki.readSelections(database));
  const plan = planDatasets(produced, selections);
  const resources = uniqueResources(produced);
  const summary = {
    target,
    namespaceId: destination.namespaceId,
    workflowName: destination.workflowName,
    resources: { keys: resources.length, bytes: totalBytes(resources) },
    unproduced: unproducedSelections(produced, selections),
  };
  if (!apply) {
    return { status: 'passed', data: { ...summary, applied: false, datasets: plan } };
  }

  const credentials = await context.steps.run('resolve-credentials', () => wiki.credentials(target, provision));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const now = new Date();
  const published = await context.steps.run('read-published-catalog', () => readPublishedCatalog(client));
  const listed = await context.steps.run('list-uploaded-keys', () => client.listKeys(wikiDatasetKeys.prefix));
  const reusable = reusableKeys({
    listed,
    published: publishedKeys(produced, published),
    now: now.getTime(),
    retentionMs: wiki.retentionMs,
    marginMs: REUSE_MARGIN_MS,
  });
  const uploads = resources.filter(({ key }) => !reusable.has(key));
  const upload = { keys: uploads.length, bytes: totalBytes(uploads), reused: resources.length - uploads.length, requests: 0 };
  if (uploads.length === 0) {
    context.steps.skip('upload-resources', 'Every resource is already uploaded');
  } else {
    // Uploads precede selection: a selected manifest never names a missing key.
    const { requests } = await context.steps.run('upload-resources', () => (
      client.putBulk(uploads, { writtenAt: now.toISOString() })
    ));
    upload.requests = requests;
  }

  const outcomes = new Map<string, SelectionOutcome>();
  const pending = plan.filter(({ state }) => state !== 'unchanged');
  if (pending.length === 0) {
    context.steps.skip('select-datasets', 'Every Dataset already selects its produced manifest');
  } else {
    await context.steps.run('select-datasets', async () => {
      for (const dataset of pending) {
        outcomes.set(dataset.datasetId, await wiki.select(database, {
          datasetId: dataset.datasetId,
          expected: dataset.selected,
          manifestRevision: dataset.produced,
        }));
      }
    });
  }
  const datasets = plan.map((dataset) => ({ ...dataset, selection: outcomes.get(dataset.datasetId) ?? 'unchanged' }));
  const data = { ...summary, applied: true, upload, datasets };
  const conflicts = datasets.filter(({ selection }) => selection === 'conflict').map(({ datasetId }) => datasetId);
  if (conflicts.length > 0) {
    return {
      status: 'failed',
      reason: `${conflicts.join(', ')} changed since this run read its selection; publication was not started. `
        + 'Run status, then publish again.',
      data: { ...data, publication: { state: 'not-started', cause: 'conflict', conflicts } },
    };
  }

  // The catalog is current when it was projected from the selections the database
  // holds now, Workshop entries included. It was read before the upload: a
  // publication since then only makes this start redundant.
  const selected = await context.steps.run('read-selection-fingerprint', () => wiki.readSelectionFingerprint(database));
  if (published?.fingerprint === selected) {
    context.steps.skip('start-publication', 'The published catalog already carries every selection');
    return { status: 'passed', data: { ...data, publication: { state: 'current', catalog: published.revision } } };
  }

  try {
    const instanceId = await context.steps.run('start-publication', () => (
      client.startWorkflow(destination.workflowName, wiki.workflowParams({ task: 'publish' }))
    ));
    return { status: 'passed', data: { ...data, publication: { state: 'started', instanceId } } };
  } catch (error) {
    return {
      status: 'failed',
      reason: `The selections are saved but unpublished: ${(error as Error).message}. `
        + `Run wiki publish --target ${target} --apply again, or let the two-hour reconciliation run publish them.`,
      data: { ...data, publication: { state: 'not-started', cause: 'start-failed' } },
    };
  }
});
