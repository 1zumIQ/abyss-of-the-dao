import { Suspense, type ReactNode } from 'react';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreCatalogContent } from '@/app/composition/lore/LoreCatalogContent';
import { notFound } from 'next/navigation';
import { publishedVersionOfStaticRoute, wikiCatalog } from '@/platform/catalog';
import { resolveLoreCategory } from '@/shared/catalog/lore-reads';

export default async function LoreCategoryLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string; category: string }>;
}) {
  const { version: rawVersion, category: rawCategory } = await params;
  // The route's static params reject an unregistered version and an unknown
  // category; their not-found page renders through this layout.
  const version = await publishedVersionOfStaticRoute(rawVersion);
  if (version === null) return children;
  const category = resolveLoreCategory(rawCategory);
  if (category) {
    // Above the Suspense boundary, so a category without entries in this
    // catalog is a stored 404 rather than a streamed 200.
    const { entries } = await wikiCatalog.getLoreIndexData(version);
    if (!entries.some((entry) => entry.category === category)) notFound();
  }

  return (
    <Suspense fallback={<CatalogShellLoadingState section="lore" />}>
      <LoreCatalogContent version={version}>
        {children}
      </LoreCatalogContent>
    </Suspense>
  );
}
