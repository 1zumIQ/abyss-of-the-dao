import 'server-only';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { getDataCacheHandler } from 'vinext/shims/cache';

/** Response Store owns both page/data entries and their edge responses. Await
 * its purge so a rejected invalidation reaches the existing retry boundary. */
export function purgeWorkshopCdnTags(tags: readonly string[]): Promise<void> {
  return runPromise(portStep(() => getDataCacheHandler().revalidateTag([...tags], { expire: 0 })));
}
