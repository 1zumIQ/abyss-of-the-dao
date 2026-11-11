import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { workshopPackageLorePath } from '@daoyuan/content/wiki-dataset/routes';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';
import { messages } from '@/features/workshop-dataset/messages';
import { workshopLoreCategoryViews, workshopPackageView } from '@/features/workshop-dataset/projection';
import { WorkshopLoreIndex } from '@/features/workshop-dataset/WorkshopPackagePages';
import { loadWorkshopPackageSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

type WorkshopLorePageParams = { locale: string; packageId: string };

// A Workshop Dataset's Lore list, from its manifest alone, searchable through
// the session its search manifest gives. Packages render on demand without a
// Suspense boundary; finite revalidation, see "KV
// consistency and ISR" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<WorkshopLorePageParams> }): Promise<Metadata> {
  const { locale: rawLocale, packageId } = await params;
  const locale = parseLocale(rawLocale);
  const workshopPackage = locale ? await wikiWorkshopDatasets.findPackage(packageId) : null;
  if (!locale || !workshopPackage) return {};
  return workshopListMetadata(
    workshopPackageView(workshopPackage),
    workshopPackageLorePath(workshopPackage.packageId),
    locale,
    { kind: 'lore', heading: translate(messages, locale, 'lore') },
  );
}

export default async function WorkshopLorePage({ params }: { params: Promise<WorkshopLorePageParams> }) {
  const { locale: rawLocale, packageId } = await params;
  const locale = parseLocale(rawLocale);
  if (!locale) notFound();
  const workshopPackage = await wikiWorkshopDatasets.requirePackage(packageId);
  const searchSession = await loadWorkshopPackageSearchSession(workshopPackage);

  return (
    <WikiRouteHeader section="workshop" breadcrumbs={workshopBreadcrumbs(locale, workshopPackage, { lore: true })}>
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopLoreIndex
          view={workshopPackageView(workshopPackage)}
          categories={workshopLoreCategoryViews(workshopPackage)}
        />
      </CatalogSearchSessionProvider>
    </WikiRouteHeader>
  );
}
