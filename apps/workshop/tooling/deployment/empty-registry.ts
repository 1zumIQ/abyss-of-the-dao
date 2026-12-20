import { REGISTRY_CURRENT_PATHNAME_V1 } from '@daoyuan/domain/registry/authority';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server/publication/drizzle-persistence';
import { classifyRegistryHistory } from '@daoyuan/registry/server/publication/verified-current';
import { z } from 'zod';
import { createNodeWorkshopDatabaseSessionFactory, resolveWorkshopNodeDatabaseConnectionConfig } from '../database/node-database';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/private-bucket-names';
import type { WorkshopDeploymentTarget } from './contracts';

/** A disabled route also returns 404, so observe the durable history and the private pointer directly. */
export async function confirmEmptyRegistry(target: WorkshopDeploymentTarget) {
  const config = resolveWorkshopNodeDatabaseConnectionConfig();
  if (config.environment !== target) throw new Error('Registry bootstrap database target mismatch');
  const session = createNodeWorkshopDatabaseSessionFactory()(config);
  const persistence = createDrizzleRegistryPublicationPersistence();
  let durable;
  try {
    durable = await session.db.transaction(async tx => ({
      durableHead: await persistence.readHead(tx, target) !== null,
      publishedReleases: await persistence.hasPublishedReleases(tx),
    }), { accessMode: 'read only' });
  } finally {
    await session.close();
  }
  const history = { ...durable, currentPointer: await hasPrivateCurrentPointer(target) };
  if (classifyRegistryHistory(history) !== 'empty') {
    throw new Error('Registry history exists without a readable current route');
  }
}

/** Lists the pointer key rather than reading it: any object there means the Registry has published. */
async function hasPrivateCurrentPointer(target: WorkshopDeploymentTarget) {
  const account = z.string().regex(/^[a-f0-9]{32}$/u).parse(process.env.CLOUDFLARE_ACCOUNT_ID);
  const url = new URL(`https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${WORKSHOP_PRIVATE_BUCKET_NAMES[target]}/objects`);
  url.searchParams.set('prefix', REGISTRY_CURRENT_PATHNAME_V1);
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN },
    redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  const listing = z.object({ success: z.literal(true), result: z.array(z.unknown()) }).safeParse(await response.json());
  if (!response.ok || !listing.success) throw new Error('Cannot list the private Registry pointer prefix');
  return listing.data.result.length > 0;
}
