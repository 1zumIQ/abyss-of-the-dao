import { CLOUDFLARE_API_URL, describeCloudflareRejection, readCloudflareEnvelope } from '@daoyuan/cli/cloudflare-api';
import { cloudflareAccountIdSchema, type Target } from '@daoyuan/cli/target';
import { runPromise } from '@daoyuan/effect-kit/run';
import { REGISTRY_CURRENT_PATHNAME_V1 } from '@daoyuan/domain/registry/authority';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server/publication/drizzle-persistence';
import { classifyRegistryHistory } from '@daoyuan/registry/server/publication/verified-current';
import * as z from 'zod';
import { createNodeWorkshopDatabaseSessionFactory, resolveWorkshopNodeDatabaseConnectionConfig } from '../database/node-database';
import { WORKSHOP_BUCKET_NAMES } from '../storage/bucket-names';

/** A disabled route also returns 404, so observe the durable history and the private pointer directly. */
export async function confirmEmptyRegistry(target: Target) {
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
async function hasPrivateCurrentPointer(target: Target) {
  const account = cloudflareAccountIdSchema.parse(process.env.CLOUDFLARE_ACCOUNT_ID);
  const url = new URL(`${CLOUDFLARE_API_URL}/accounts/${account}/r2/buckets/${WORKSHOP_BUCKET_NAMES.private[target]}/objects`);
  url.searchParams.set('prefix', REGISTRY_CURRENT_PATHNAME_V1);
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN },
    redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  const envelope = await runPromise(readCloudflareEnvelope(response));
  if (!response.ok || !envelope?.success) {
    throw new Error(`Cannot list the private Registry pointer prefix: ${describeCloudflareRejection(response, envelope)}`);
  }
  return z.array(z.unknown()).parse(envelope.result).length > 0;
}
