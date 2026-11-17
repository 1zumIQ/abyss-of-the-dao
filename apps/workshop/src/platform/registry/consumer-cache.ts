import 'server-only';

import { revalidatePath } from 'next/cache';
import { purgeWorkshopCdnTags } from '#workshop/provider/cache-invalidation';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { workshopRegistryPublicCacheTag } from '@daoyuan/registry/domain/public-cache-policy';
import type { RegistryConsumerCacheInvalidation } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

/** The Route Handler drains page revalidation and awaits API purge before acknowledging refresh. */
export async function revalidateWorkshopConsumerCache(
  plan: RegistryConsumerCacheInvalidation = { kind: 'all' },
): Promise<void> {
  if (plan.kind === 'none') return;
  const environment = resolveWorkshopDeploymentEnvironment();
  if (plan.kind === 'all') {
    revalidatePath('/workshop/[locale]/(site)/(consumer)', 'page');
    revalidatePath('/workshop/[locale]/(site)/(consumer)/packages', 'layout');
    revalidatePath('/workshop/[locale]/(site)/(consumer)/publishers', 'layout');
    await purgeWorkshopCdnTags([workshopRegistryPublicCacheTag(environment)]);
    return;
  }
  // Every stored page representation carries its localized pathname tag.
  // Batch the exact page and API tags so a long history does not fan out a
  // separate Response Store purge for every locale/version combination.
  const tags = new Set(plan.apiScopes.map(scope => workshopRegistryPublicCacheTag(environment, scope)));
  for (const path of plan.pagePaths) {
    for (const locale of SUPPORTED_LOCALES) {
      tags.add(`/workshop/${locale}${path.slice('/workshop'.length)}`);
    }
  }
  await purgeWorkshopCdnTags([...tags]);
}
