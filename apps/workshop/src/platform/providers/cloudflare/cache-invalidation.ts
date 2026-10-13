import 'server-only';

import { getDataCacheHandler } from 'vinext/shims/cache';

/** Response Store owns both page/data entries and their edge responses. Await
 * its purge so a rejected invalidation reaches the existing retry boundary. */
export async function purgeWorkshopCdnTag(tag: string): Promise<void> {
  await getDataCacheHandler().revalidateTag(tag, { expire: 0 });
}
