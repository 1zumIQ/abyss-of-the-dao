import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import {
  isWorkshopLoreCategorySegment,
  workshopPackageLoreCategoryPath,
} from '@daoyuan/content/wiki-dataset/routes';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';
import {
  workshopLoreCategoryViews,
  workshopLoreIds,
  workshopPackageView,
  type WorkshopLoreCategoryView,
} from '@/features/workshop-dataset/projection';
import { WorkshopLoreCategoryPage } from '@/features/workshop-dataset/WorkshopPackagePages';
import {
  loadWorkshopPackageSearchSession,
  wikiWorkshopDatasets,
  type WorkshopPackage,
} from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

type WorkshopLoreCategoryPageParams = { locale: string; packageId: string; category: string };

// One Lore category of a Workshop Dataset, from its manifest alone. Categories
// are open text: one the manifest does not list is a stored 404. Packages
// render on demand without a Suspense boundary; finite revalidation, see "KV
// consistency and ISR" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

function categoryOf(workshopPackage: WorkshopPackage, rawCategory: string): WorkshopLoreCategoryView | undefined {
  return workshopLoreCategoryViews(workshopPackage)
    .find(({ category }) => isWorkshopLoreCategorySegment(rawCategory, category));
}

export async function generateMetadata(
  { params }: { params: Promise<WorkshopLoreCategoryPageParams> },
): Promise<Metadata> {
  const { locale: rawLocale, packageId, category: rawCategory } = await params;
  const locale = parseLocale(rawLocale);
  const workshopPackage = locale ? await wikiWorkshopDatasets.findPackage(packageId) : null;
  const category = workshopPackage ? categoryOf(workshopPackage, rawCategory) : undefined;
  if (!locale || !workshopPackage || !category) return {};
  return workshopListMetadata(
    workshopPackageView(workshopPackage),
    workshopPackageLoreCategoryPath(workshopPackage.packageId, category.category),
    locale,
    { kind: 'category', heading: category.category },
  );
}

export default async function WorkshopLoreCategoryRoutePage(
  { params }: { params: Promise<WorkshopLoreCategoryPageParams> },
) {
  const { locale: rawLocale, packageId, category: rawCategory } = await params;
  const locale = parseLocale(rawLocale);
  if (!locale) notFound();
  const workshopPackage = await wikiWorkshopDatasets.requirePackage(packageId);
  const category = categoryOf(workshopPackage, rawCategory);
  if (!category) notFound();
  const searchSession = await loadWorkshopPackageSearchSession(workshopPackage);

  return (
    <WikiRouteHeader
      section="workshop"
      breadcrumbs={workshopBreadcrumbs(locale, workshopPackage, { category: category.category })}
    >
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopLoreCategoryPage
          view={workshopPackageView(workshopPackage)}
          category={category}
          loreIds={workshopLoreIds(workshopPackage)}
        />
      </CatalogSearchSessionProvider>
    </WikiRouteHeader>
  );
}
