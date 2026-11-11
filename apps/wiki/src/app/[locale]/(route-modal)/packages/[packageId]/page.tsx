import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parseLocale } from '@daoyuan/i18n/core';
import { workshopPackagePath } from '@daoyuan/content/wiki-dataset/routes';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { workshopBreadcrumbs } from '@/features/workshop-dataset/breadcrumbs';
import { workshopListMetadata } from '@/features/workshop-dataset/metadata';
import {
  loadWorkshopCharacterCards,
  workshopPackageView,
} from '@/features/workshop-dataset/projection';
import { WorkshopPackageGallery } from '@/features/workshop-dataset/WorkshopPackagePages';
import { loadWorkshopPackageSearchSession, wikiWorkshopDatasets } from '@/platform/catalog';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

type WorkshopPackagePageParams = { locale: string; packageId: string };

// A Workshop Dataset's character gallery. Packages render on demand; the page
// renders no Suspense boundary, so its package and search session reads fail
// the response status on unusable published bytes. The search query is client
// state: the stored page ignores the query string. Catalog content: finite revalidation, see "KV
// consistency and ISR" in docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const dynamic = 'force-static';
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<WorkshopPackagePageParams> }): Promise<Metadata> {
  const { locale: rawLocale, packageId } = await params;
  const locale = parseLocale(rawLocale);
  const workshopPackage = locale ? await wikiWorkshopDatasets.findPackage(packageId) : null;
  if (!locale || !workshopPackage) return {};
  return workshopListMetadata(
    workshopPackageView(workshopPackage),
    workshopPackagePath(workshopPackage.packageId),
    locale,
    { kind: 'package' },
  );
}

export default async function WorkshopPackagePage({ params }: { params: Promise<WorkshopPackagePageParams> }) {
  const { locale: rawLocale, packageId } = await params;
  const locale = parseLocale(rawLocale);
  if (!locale) notFound();
  const workshopPackage = await wikiWorkshopDatasets.requirePackage(packageId);
  const [cards, searchSession] = await Promise.all([
    loadWorkshopCharacterCards(workshopPackage),
    loadWorkshopPackageSearchSession(workshopPackage),
  ]);

  return (
    <WikiRouteHeader section="workshop" breadcrumbs={workshopBreadcrumbs(locale, workshopPackage)}>
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopPackageGallery view={workshopPackageView(workshopPackage)} cards={cards} />
      </CatalogSearchSessionProvider>
    </WikiRouteHeader>
  );
}
