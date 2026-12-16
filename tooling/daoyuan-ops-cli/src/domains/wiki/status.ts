import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiStatusContract } from './contract';
import { provenanceOnlyDatasets, readPublishedCatalog } from './datasets';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../kernel/step';

/**
 * Where each builtin Dataset stands: `unselected` when the database selects
 * another manifest than this checkout produces, `unpublished` when the public
 * catalog references another manifest than the selected one, `not-produced`
 * when this checkout no longer produces a selected or published Dataset.
 * `provenance-only` is in sync: the published manifest is the selected one
 * and differs from this checkout's only in provenance, so `wiki publish`
 * keeps it.
 */
type DatasetState = 'in-sync' | 'provenance-only' | 'unselected' | 'unpublished' | 'not-produced';

/**
 * Beside the builtin Datasets, `publication` answers for every selection,
 * Workshop entries included: `pending` while the public catalog was not
 * projected from the selections the database holds now. A run then publishes
 * them: the next requested one, or the two-hour reconciliation. A checkout
 * whose projection formats differ from the deployed Workshop's also reads as
 * pending.
 */
export default defineOperation(wikiStatusContract, Effect.fn('ops-cli.wiki.status')(function* ({ target }, context) {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = yield* step(context, 'resolve-destination', portStep(() => wiki.destination(target, provision)));
  const produced = yield* step(context, 'produce-datasets', portStep(() => wiki.produce(provision)));
  const database = yield* step(context, 'resolve-database', portStep(() => wiki.database(target, provision)));
  const selections = yield* step(context, 'read-selections', portStep(() => wiki.readSelections(database)));
  const selected = yield* step(context, 'read-selection-fingerprint', portStep(() => wiki.readSelectionFingerprint(database)));
  const credentials = yield* step(context, 'resolve-credentials', portStep(() => wiki.credentials(target, provision)));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const published = yield* step(context, 'read-published-catalog', readPublishedCatalog(client));
  const producedById = new Map(produced.map(({ datasetId, manifestRevision }) => [datasetId, manifestRevision]));
  const selectedById = new Map(selections.map(({ datasetId, manifestRevision }) => [datasetId, manifestRevision]));
  const ids = [...new Set([...producedById.keys(), ...selectedById.keys(), ...published?.builtin.keys() ?? []])].sort();
  const revisions = ids.map((datasetId) => ({
    datasetId,
    produced: producedById.get(datasetId) ?? null,
    selected: selectedById.get(datasetId) ?? null,
    published: published?.builtin.get(datasetId) ?? null,
  }));
  const differing = revisions.flatMap(({ datasetId, produced: own, selected: chosen, published: live }) => (
    own !== null && chosen !== null && chosen !== own && live === chosen ? [{ datasetId, stored: chosen }] : []
  ));
  const provenanceOnly = differing.length === 0
    ? new Set<string>()
    : yield* step(context, 'compare-content', provenanceOnlyDatasets(client, differing, wiki.publishesProduced));
  const datasets = revisions.map((dataset) => {
    const state: DatasetState = dataset.produced === null
      ? 'not-produced'
      : provenanceOnly.has(dataset.datasetId)
        ? 'provenance-only'
        : dataset.selected !== dataset.produced
          ? 'unselected'
          : dataset.published !== dataset.selected ? 'unpublished' : 'in-sync';
    return { ...dataset, state };
  });
  return {
    status: 'passed',
    data: {
      target,
      namespaceId: destination.namespaceId,
      inSync: published !== null && datasets.every(({ state }) => state === 'in-sync' || state === 'provenance-only'),
      catalog: published === null ? null : { revision: published.revision, fingerprint: published.fingerprint },
      publication: { selected, published: published?.fingerprint ?? null, pending: published?.fingerprint !== selected },
      datasets,
    },
  };
}));
