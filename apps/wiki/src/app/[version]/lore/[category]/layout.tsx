import { Suspense, type ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreCatalogContent } from '@/app/composition/lore/LoreCatalogContent';

export default async function LoreCategoryLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ version: string }>;
}) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <Suspense fallback={<CatalogShellLoadingState section="lore" />}>
      <LoreCatalogContent version={version}>
        {children}
      </LoreCatalogContent>
    </Suspense>
  );
}
