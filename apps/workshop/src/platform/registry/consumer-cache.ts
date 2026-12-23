import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { revalidatePath } from 'next/cache';
import { purgeWorkshopCdnTags } from '#workshop/provider/cache-invalidation';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { workshopRegistryPublicCacheTag } from '@daoyuan/registry/domain/public-cache-policy';
import type { RegistryConsumerCacheInvalidation } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { WORKSHOP_SITEMAP_PATH } from '@daoyuan/content/workshop-identity';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

/** The Route Handler drains page revalidation and awaits API purge before acknowledging refresh. */
export function revalidateWorkshopConsumerCache(
  plan: RegistryConsumerCacheInvalidation = { kind: 'all' },
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    if (plan.kind === 'none') return;
    const environment = resolveWorkshopDeploymentEnvironment();
    if (plan.kind === 'all') {
      revalidatePath('/workshop/[locale]/(site)/(consumer)', 'page');
      revalidatePath(WORKSHOP_SITEMAP_PATH);
      revalidatePath('/workshop/[locale]/(site)/(consumer)/packages', 'layout');
      revalidatePath('/workshop/[locale]/(site)/(consumer)/publishers', 'layout');
      yield* portStep(() => purgeWorkshopCdnTags([workshopRegistryPublicCacheTag(environment)]));
      return;
    }
    // Every stored page representation carries its localized pathname tag.
    // Batch the exact page and API tags so a long history does not fan out a
    // separate Response Store purge for every locale/version combination.
    const tags = new Set(plan.apiScopes.map(scope => workshopRegistryPublicCacheTag(environment, scope)));
    // The sitemap lists what the directory lists, so they change together; it has no locale.
    if (plan.pagePaths.includes('/workshop')) tags.add(WORKSHOP_SITEMAP_PATH);
    for (const path of plan.pagePaths) {
      for (const locale of SUPPORTED_LOCALES) {
        tags.add(`/workshop/${locale}${path.slice('/workshop'.length)}`);
      }
    }
    yield* portStep(() => purgeWorkshopCdnTags([...tags]));
  }));
}
