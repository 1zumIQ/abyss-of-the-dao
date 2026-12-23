import type { ReactNode } from 'react';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreCatalogContent } from '@/app/composition/lore/LoreCatalogContent';
import { notFound } from 'next/navigation';
import { publishedVersionOfStaticRoute, wikiCatalog } from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';
import { NavigationSuspense } from '@daoyuan/ui/navigation-suspense';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export default function LoreCategoryLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string; category: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const { version: rawVersion, category: rawCategory } = yield* portStep(() => params);
    // The route's static params reject an unregistered version and an unknown
    // category; their not-found page renders through this layout.
    const version = yield* portStep(() => publishedVersionOfStaticRoute(rawVersion));
    if (version === null) return children;
    const category = resolveLoreCategory(rawCategory);
    if (category) {
      // Before the content, so a category without entries in this catalog is
      // a stored 404.
      const { entries } = yield* portStep(() => wikiCatalog.getLoreIndexData(version));
      if (!entries.some((entry) => entry.category === category)) notFound();
    }

    return (
      <NavigationSuspense fallback={<CatalogShellLoadingState section="lore" />}>
        <LoreCatalogContent version={version}>
          {children}
        </LoreCatalogContent>
      </NavigationSuspense>
    );
  }));
}
