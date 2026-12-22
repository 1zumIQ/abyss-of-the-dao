import { REGISTRY_DISCOVERY_PATH_V1 } from '@daoyuan/domain/registry/authority';
import { runPromise } from '@daoyuan/effect-kit/run';
import { createWorkshopRegistrySnapshotClient } from '@daoyuan/registry/client';
import { loadPublishedWorkshopRegistryReviewedCardCatalog } from '@daoyuan/registry/server/card-catalog';
import { createRegistryCardManifestSetV1, validateCardManifestDrift } from '@daoyuan/registry/server/publication/maintenance';
import { workshopDeploymentTargetSchema } from '../deployment/contracts';
import { proveWorkshopDatabase } from '../deployment/database-compatibility';
import { proveCurrentRegistry, requireTargetRegistry } from '../deployment/registry-compatibility';

async function check() {
  const environment = workshopDeploymentTargetSchema.parse(process.argv[2]);
  const database = await proveWorkshopDatabase(process.env.PUBLIC_SITE_ORIGIN);
  if (database === 'unsupported') console.warn('The running Workshop version cannot report its database columns; skipped that check');
  const currentUrl = new URL(REGISTRY_DISCOVERY_PATH_V1, process.env.PUBLIC_SITE_ORIGIN).href;
  const cards = await loadPublishedWorkshopRegistryReviewedCardCatalog();
  if (!cards.length) throw new Error('Empty candidate Card Data');
  const target = createRegistryCardManifestSetV1(cards.map(card => card.published));
  const generation = await proveCurrentRegistry({
    readHead: () => fetch(currentUrl + '?proof=' + crypto.randomUUID(), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30000),
    }),
    async verify(response) {
      const client = createWorkshopRegistrySnapshotClient({
        currentUrl, cacheStorage: null,
        fetch: (url, init) => url === currentUrl ? Promise.resolve(response) : fetch(url, init),
      });
      const handle = requireTargetRegistry(await client.load(), environment);
      await runPromise(validateCardManifestDrift(target, handle.index));
      return handle;
    },
    async verifyEmpty() {
      const { confirmEmptyRegistry } = await import('../deployment/empty-registry');
      await confirmEmptyRegistry(environment);
      await runPromise(validateCardManifestDrift(target, null));
    },
  });
  console.log('Verified Workshop Registry', environment, generation, 'against', cards.length, 'cards; database', database);
}

check().catch(error => {
  console.error('Workshop compatibility check failed', error);
  process.exitCode = 1;
});
