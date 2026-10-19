import 'server-only';

import { revalidatePath } from 'next/cache';
import { purgeWorkshopCdnTag } from '#workshop/provider/cache-invalidation';
import { resolveWorkshopDeploymentEnvironment } from '#workshop/provider/runtime-environment';
import { workshopRegistryPublicCacheTag } from '@/modules/registry/domain/public-cache-policy';

/** One existing content-change operation owns both page and public API caches. */
export async function revalidateWorkshopConsumerCache(): Promise<void> {
  // The locale pattern covers both variants; the framework drains it before 204.
  revalidatePath('/workshop/[locale]/(site)/(consumer)', 'layout');
  await purgeWorkshopCdnTag(workshopRegistryPublicCacheTag(resolveWorkshopDeploymentEnvironment()));
}
