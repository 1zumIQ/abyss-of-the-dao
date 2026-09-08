import 'server-only';

import { revalidatePath } from 'next/cache';
import { purgeWorkshopCdnTag } from '#workshop/provider/cache-invalidation';
import { resolveWorkshopDeploymentEnvironment } from '#workshop/provider/runtime-environment';
import { workshopRegistryPublicCacheTag } from '@/modules/registry/domain/public-cache-policy';

/** One existing content-change operation owns both page and public API caches. */
export async function revalidateWorkshopConsumerCache(): Promise<void> {
  // The framework drains this request-scoped page revalidation before sending 204.
  revalidatePath('/workshop/(consumer)', 'layout');
  await purgeWorkshopCdnTag(workshopRegistryPublicCacheTag(resolveWorkshopDeploymentEnvironment()));
}
