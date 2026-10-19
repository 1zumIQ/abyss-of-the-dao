import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  resolveCachedDirectShareLanding,
  searchParamsRecordToURLSearchParams,
} from '@/modules/catalog/sharing/server';
import { metadataFromShareLanding, ShareLandingBackground } from './share-page';

type SharePageSearchParams = Record<string, string | string[] | undefined>;

type SharePageProps = {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<SharePageSearchParams>;
};

export const dynamic = 'force-dynamic';
export const revalidate = 0;

async function resolveSharePage(searchParams: Promise<SharePageSearchParams> | undefined) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const query = searchParamsRecordToURLSearchParams(resolvedSearchParams).toString();
  return {
    canonicalPath: query ? `/share?${query}` : '/share',
    result: await resolveCachedDirectShareLanding(query),
  };
}

export async function generateMetadata({ params, searchParams }: SharePageProps) {
  const { canonicalPath, result } = await resolveSharePage(searchParams);
  if (result.kind === 'invalid') notFound();
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return metadataFromShareLanding(result, canonicalPath, locale);
}

export default async function SharePage({ params, searchParams }: SharePageProps) {
  const { result } = await resolveSharePage(searchParams);
  if (result.kind === 'invalid') notFound();
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  return ShareLandingBackground({ result, locale });
}
