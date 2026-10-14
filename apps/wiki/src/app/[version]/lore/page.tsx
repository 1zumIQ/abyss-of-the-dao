import { messages } from '@/app/composition/route-messages';
import { DEFAULT_LOCALE, translate } from '@daoyuan/i18n/core';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  PUBLISHED_VERSION_KEYS,
  normalizeVersionKey,
  VERSION_LABELS,
} from '@daoyuan/catalog/versioning';
import { CatalogShellLoadingState } from '@/app/composition/CatalogRouteLoading';
import { LoreIndexRouteContent } from '@/app/composition/lore/LoreIndexRouteContent';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';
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

export async function generateMetadata({ params }: { params: Promise<LoreIndexPageParams> }): Promise<Metadata> {
  const { version: rawVersion } = await params;
  const version = normalizeVersionKey(rawVersion);
  if (!version) return {};

  const url = loreIndexPath(version);
  return {
    title: formatWikiTitle(translate(messages, DEFAULT_LOCALE, 'lore'), VERSION_LABELS[version]),
    description: translate(messages, DEFAULT_LOCALE, 'loreDescription', { p0: VERSION_LABELS[version] }),
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: formatWikiTitle(translate(messages, DEFAULT_LOCALE, 'lore')),
      description: translate(messages, DEFAULT_LOCALE, 'browseLore', { p0: VERSION_LABELS[version] }),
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
