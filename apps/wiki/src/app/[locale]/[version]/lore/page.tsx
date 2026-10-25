import { messages } from '@/app/composition/route-messages';
import { parseLocale, translate } from '@daoyuan/i18n/core';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  VERSION_LABELS,
} from '@daoyuan/content/versioning';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreIndexRouteContent } from '@/app/composition/lore/LoreIndexRouteContent';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';

type LoreIndexPageParams = {
  version: string;
};

export const dynamicParams = false;
export const dynamic = 'force-static';
export const revalidate = false;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function generateMetadata({ params }: { params: Promise<LoreIndexPageParams & { locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale, version: rawVersion } = await params;
  const locale = parseLocale(rawLocale);
  const version = normalizeVersionKey(rawVersion);
  if (!locale || !version) return {};

  const url = loreIndexPath(version);
  return {
    title: formatWikiTitle(translate(messages, locale, 'lore'), VERSION_LABELS[version]),
    description: translate(messages, locale, 'loreDescription', { p0: VERSION_LABELS[version] }),
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: formatWikiTitle(translate(messages, locale, 'lore')),
      description: translate(messages, locale, 'browseLore', { p0: VERSION_LABELS[version] }),
      url,
    },
  };
}

export default async function LorePage({ params }: { params: Promise<LoreIndexPageParams> }) {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) notFound();

  return (
    <Suspense fallback={<CatalogShellLoadingState section="lore" />}>
      <LoreIndexRouteContent version={version} />
    </Suspense>
  );
}
