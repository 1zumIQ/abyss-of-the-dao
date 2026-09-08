import 'server-only';

import { getCdnCacheAdapter } from 'vinext/shims/cdn-cache';

/** API responses live in the CDN, not Next's Data Cache. Await the existing
 * adapter so a rejected purge reaches the caller's retry boundary directly. */
export async function purgeWorkshopCdnTag(tag: string): Promise<void> {
  await getCdnCacheAdapter().revalidateTag(tag, { expire: 0 });
}
