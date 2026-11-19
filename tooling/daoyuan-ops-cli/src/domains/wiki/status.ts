import { defineOperation } from '../../kernel/operation';
import { provisionContext } from '../../kernel/provision-context';
import { createWikiCloudflareClient } from './cloudflare';
import { wikiStatusContract } from './contract';
import { readPublishedCatalog } from './datasets';

/**
 * Where each builtin Dataset stands: `unselected` when the database selects
 * another manifest than this checkout produces, `unpublished` when the public
 * catalog references another manifest than the selected one, `not-produced`
 * when this checkout no longer produces a selected or published Dataset.
 */
type DatasetState = 'in-sync' | 'unselected' | 'unpublished' | 'not-produced';

/**
 * Beside the builtin Datasets, `publication` answers for every selection,
 * Workshop entries included: `pending` while the public catalog was not
 * projected from the selections the database holds now. A run then publishes
 * them: the next requested one, or the two-hour reconciliation. A checkout
 * whose projection formats differ from the deployed Workshop's also reads as
 * pending. `gateways.ready` is false while either AI Gateway is missing or the
 * token may not read it.
 */
export default defineOperation(wikiStatusContract, async ({ target }, context) => {
  const wiki = context.subject.provision;
  const provision = provisionContext(context);
  const destination = await context.steps.run('resolve-destination', () => wiki.destination(target, provision));
  const produced = await context.steps.run('produce-datasets', () => wiki.produce(provision));
  const database = await context.steps.run('resolve-database', () => wiki.database(target, provision));
  const selections = await context.steps.run('read-selections', () => wiki.readSelections(database));
  const selected = await context.steps.run('read-selection-fingerprint', () => wiki.readSelectionFingerprint(database));
  const credentials = await context.steps.run('resolve-credentials', () => wiki.credentials(target, provision));
  const client = createWikiCloudflareClient({ credentials, namespaceId: destination.namespaceId, signal: context.signal });
  const published = await context.steps.run('read-published-catalog', () => readPublishedCatalog(client));
  // The AI Gateways the target's Workshop Worker reaches its models through when a provider row selects
  // Gateway access, by the `<worker>-wiki` and `<worker>-script-review` convention its gateway maps follow.
  // The Worker's own availability check sees only its AI binding, so these lookups are the readiness gate.
  // A provider row with its own `gateway` names another gateway, which this does not read.
  const gateways = await context.steps.run('read-ai-gateways', async () => {
    const read = async (id: string) => ({ id, state: await client.readGateway(id) });
    const [wikiGateway, scriptReview] = await Promise.all([
      read(`${destination.workerName}-wiki`),
      read(`${destination.workerName}-script-review`),
    ]);
    return { wiki: wikiGateway, scriptReview };
  });

  const producedById = new Map(produced.map(({ datasetId, manifestRevision }) => [datasetId, manifestRevision]));
  const selectedById = new Map(selections.map(({ datasetId, manifestRevision }) => [datasetId, manifestRevision]));
  const ids = [...new Set([...producedById.keys(), ...selectedById.keys(), ...published?.builtin.keys() ?? []])].sort();
  const datasets = ids.map((datasetId) => {
    const revisions = {
      produced: producedById.get(datasetId) ?? null,
      selected: selectedById.get(datasetId) ?? null,
      published: published?.builtin.get(datasetId) ?? null,
    };
    const state: DatasetState = revisions.produced === null
      ? 'not-produced'
      : revisions.selected !== revisions.produced
        ? 'unselected'
        : revisions.published !== revisions.selected ? 'unpublished' : 'in-sync';
    return { datasetId, ...revisions, state };
  });
  return {
    status: 'passed',
    data: {
      target,
      namespaceId: destination.namespaceId,
      inSync: published !== null && datasets.every(({ state }) => state === 'in-sync'),
      catalog: published === null ? null : { revision: published.revision, fingerprint: published.fingerprint },
      publication: { selected, published: published?.fingerprint ?? null, pending: published?.fingerprint !== selected },
      datasets,
      gateways: { ready: gateways.wiki.state === 'ready' && gateways.scriptReview.state === 'ready', ...gateways },
    },
  };
});
