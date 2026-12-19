import { REGISTRY_CURRENT_PATHNAME_V1 } from '@daoyuan/domain/registry/authority';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server/publication/drizzle-persistence';
import { z } from 'zod';
import { createNodeWorkshopDatabaseSessionFactory, resolveWorkshopNodeDatabaseConnectionConfig } from '../database/node-database';
import { WORKSHOP_PRIVATE_BUCKET_NAMES } from '../storage/sync-private-bucket-cors';
import type { WorkshopDeploymentTarget } from './contracts';

/** A disabled route also returns 404. Check the private pointer and durable history independently. */
export async function confirmEmptyRegistry(target: WorkshopDeploymentTarget) {
  const config = resolveWorkshopNodeDatabaseConnectionConfig();
  if (config.environment !== target) throw new Error('Registry bootstrap database target mismatch');
  const session = createNodeWorkshopDatabaseSessionFactory()(config);
  try {
    const persistence = createDrizzleRegistryPublicationPersistence();
    await session.db.transaction(async tx => {
      if (await persistence.readHead(tx, target) || await persistence.hasPublishedReleases(tx)) {
        throw new Error('Registry history exists without a readable pointer');
      }
    }, { accessMode: 'read only' });
  } finally {
    await session.close();
  }
  const account = z.string().regex(/^[a-f0-9]{32}$/u).parse(process.env.CLOUDFLARE_ACCOUNT_ID);
  const bucket = WORKSHOP_PRIVATE_BUCKET_NAMES[target];
  const url = new URL(`https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects`);
  url.searchParams.set('prefix', REGISTRY_CURRENT_PATHNAME_V1);
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN },
    redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !z.object({ success: z.literal(true), result: z.array(z.unknown()).length(0) }).safeParse(await response.json()).success) {
    throw new Error('Cannot confirm an empty private Registry pointer prefix');
  }
}
