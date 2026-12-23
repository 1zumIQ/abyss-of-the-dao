import * as Effect from 'effect/Effect';
import type { MetadataRoute } from 'next';

import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { localizedSitemapEntries } from '@daoyuan/i18n/routing';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import { parseHttpsOrigin } from '@daoyuan/schema/origin';

import { loadWorkshopMaterializedRegistryContext } from '@/platform/registry/materialized-runtime';

// Refreshed with the directory page, see docs/architecture/workshop-cache-invalidation.md.
export const revalidate = 31_536_000;

/**
 * The Workshop's indexable pages: the directory, every package it lists and
 * the publishers of those packages, all from one verified Registry generation.
 * A failed read fails the response, so no partial or empty inventory is ever
 * published. Exact releases are left out: each repeats its package's page for
 * one version, and that page's history links them.
 */
export default function sitemap(): Promise<MetadataRoute.Sitemap> {
  return runPromise(Effect.gen(function* () {
    const origin = parseHttpsOrigin(process.env.PUBLIC_SITE_ORIGIN)?.origin;
    if (origin === undefined) return yield* Effect.fail(new TypeError('The Workshop sitemap needs a public site origin'));
    const { query } = yield* portStep(() => loadWorkshopMaterializedRegistryContext());
    const packages = query.listDirectory();

    // The directory lists the latest publication first, so a page's first package dates it.
    const publishers = new Map<string, string>();
    for (const { publisherId, latestPublishedAt } of packages) {
      if (publisherId !== null && !publishers.has(publisherId)) publishers.set(publisherId, latestPublishedAt);
    }
    const page = (pathname: string, lastModified: string | undefined) => (
      localizedSitemapEntries(origin, pathname, { lastModified }, '/workshop')
    );
    return [
      ...page('/workshop', packages[0]?.latestPublishedAt),
      ...packages.flatMap(({ packageId, latestPublishedAt }) => page(workshopPackagePagePath(packageId), latestPublishedAt)),
      ...[...publishers].flatMap(([publisherId, publishedAt]) => page(workshopPublisherPagePath(publisherId), publishedAt)),
    ];
  }));
}
