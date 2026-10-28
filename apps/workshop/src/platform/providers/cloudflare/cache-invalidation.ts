import 'server-only';

import { getDataCacheHandler } from 'vinext/shims/cache';

/** Response Store owns both page/data entries and their edge responses. Await
 * its purge so a rejected invalidation reaches the existing retry boundary. */
export async function purgeWorkshopCdnTags(tags: readonly string[]): Promise<void> {
  await getDataCacheHandler().revalidateTag([...tags], { expire: 0 });
}
