import type { WikiPublicationProvision } from '@daoyuan/app-manifest/provisions';
import { formatCliFailure } from '@daoyuan/cli/failure';
import type { OperationResult } from '@daoyuan/cli/operation';
import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiPublishContract } from './contract';
import {
  planDatasets,
  provenanceOnlyDatasets,
  publishedKeys,
  readPublishedCatalog,
  reusableKeys,
  totalBytes,
  uniqueResources,
  unproducedSelections,
} from './datasets';
import { step } from '../../kernel/step';

/** A reused key outside the published catalog must outlive the window by this long, which covers the run and its publication. */
const REUSE_MARGIN_MS = 24 * 60 * 60 * 1_000;

type SelectionOutcome = Awaited<ReturnType<WikiPublicationProvision['select']>>;

/**
 * Publishes the builtin Datasets of this checkout. It uploads every immutable
 * resource the namespace lacks, then selects each new or changed manifest in
 * its own conditional transaction, then starts one run of the publication
 * Workflow, which only references what was uploaded. A conflict stops before
 * publication; a failed start leaves the selections saved for the next run.
 * A changed Dataset whose selected manifest already publishes the produced
 * content, differing only in provenance, keeps its selection: it uploads
 * nothing for it and changes no page. That comparison reads the namespace,
 * so a plan without `--apply` still reports such a Dataset as `changed`;
 * `wiki status` reports it as `provenance-only`.
 *
 * The run is started whenever the public catalog does not carry the
 * fingerprint of the current selections, so the command also publishes a
 * pending Workshop selection and re-projects after a deployment that changed
 * the projection format, with nothing to upload or select.
 */
export default defineOperation(wikiPublishContract, Effect.fn('ops-cli.wiki.publish')(function* ({ target, apply }, context) {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = yield* step(context, 'resolve-destination', portStep(() => wiki.destination(target, provision)));
  const produced = yield* step(context, 'produce-datasets', portStep(() => wiki.produce(provision)));
  const database = yield* step(context, 'resolve-database', portStep(() => wiki.database(target, provision)));
  const selections = yield* step(context, 'read-selections', portStep(() => wiki.readSelections(database)));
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

  const credentials = yield* step(context, 'resolve-credentials', portStep(() => wiki.credentials(target, provision)));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const now = new Date();
  const published = yield* step(context, 'read-published-catalog', readPublishedCatalog(client));
  const changed = plan.flatMap(({ datasetId, state, selected }) => (state === 'changed' && selected !== null ? [{ datasetId, stored: selected }] : []));
  let provenanceOnly = new Set<string>();
  if (changed.length === 0) {
    context.steps.skip('compare-content', 'No selected Dataset differs from this checkout');
  } else {
    provenanceOnly = yield* step(context, 'compare-content', provenanceOnlyDatasets(client, changed, wiki.publishesProduced));
  }
  const selecting = produced.filter(({ datasetId }) => !provenanceOnly.has(datasetId));
  const listed = yield* step(context, 'list-uploaded-keys', client.listKeys(wikiDatasetKeys.prefix));
  const reusable = reusableKeys({
    listed,
    published: publishedKeys(selecting, published),
    now: now.getTime(),
    retentionMs: wiki.retentionMs,
    marginMs: REUSE_MARGIN_MS,
  });
  const selectedResources = uniqueResources(selecting);
  const uploads = selectedResources.filter(({ key }) => !reusable.has(key));
  const upload = { keys: uploads.length, bytes: totalBytes(uploads), reused: selectedResources.length - uploads.length, requests: 0 };
  if (uploads.length === 0) {
    context.steps.skip('upload-resources', 'Every resource is already uploaded');
  } else {
    // Uploads precede selection: a selected manifest never names a missing key.
    const { requests } = yield* step(context, 'upload-resources', client.putBulk(uploads, { writtenAt: now.toISOString() }));
    upload.requests = requests;
  }

  const outcomes = new Map<string, SelectionOutcome>();
  const planned = plan.map((dataset) => (provenanceOnly.has(dataset.datasetId) ? { ...dataset, state: 'provenance-only' as const } : dataset));
  const pending = planned.filter(({ state }) => state === 'new' || state === 'changed');
  if (pending.length === 0) {
    context.steps.skip('select-datasets', 'Every Dataset already selects its produced manifest');
  } else {
    yield* step(context, 'select-datasets', Effect.gen(function* () {
      for (const dataset of pending) {
        outcomes.set(dataset.datasetId, (yield* awaitPort(wiki.select(database, {
          datasetId: dataset.datasetId,
          expected: dataset.selected,
          manifestRevision: dataset.produced,
        }))));
      }
    }));
  }
  const datasets = planned.map((dataset) => ({ ...dataset, selection: outcomes.get(dataset.datasetId) ?? 'unchanged' }));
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
  const selected = yield* step(context, 'read-selection-fingerprint', portStep(() => wiki.readSelectionFingerprint(database)));
  if (published?.fingerprint === selected) {
    context.steps.skip('start-publication', 'The published catalog already carries every selection');
    return { status: 'passed', data: { ...data, publication: { state: 'current', catalog: published.revision } } };
  }

  return yield* step(context, 'start-publication', Effect.suspend(() => (
    client.startWorkflow(destination.workflowName, wiki.workflowParams({ task: 'publish' }))
  ))).pipe(
    Effect.map((instanceId): OperationResult => ({ status: 'passed', data: { ...data, publication: { state: 'started', instanceId } } })),
    Effect.catch((error) => Effect.succeed<OperationResult>({
      status: 'failed',
      reason: 'The selections are saved but unpublished. '
        + `Run wiki publish --target ${target} --apply again, or let the two-hour reconciliation run publish them: ${formatCliFailure(error, 'unknown error')}`,
      data: { ...data, publication: { state: 'not-started', cause: 'start-failed' } },
    })),
  );
}));
