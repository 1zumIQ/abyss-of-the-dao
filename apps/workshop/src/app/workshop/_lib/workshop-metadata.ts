import type { Metadata } from 'next';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { localeAlternates, openGraphLocale } from '@daoyuan/i18n/routing';

import { messages } from '@/app/workshop/_lib/application-messages';

export interface WorkshopMetadataEnvironment {
  publicSiteOrigin?: string;
  runtimeEnvironment?: string;
}

export function resolveWorkshopPublicOrigin(
  value: string | undefined,
): URL | undefined {
  if (!value || value !== value.trim()) return undefined;

  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:'
      || url.origin !== value
      || url.username.length > 0
      || url.password.length > 0
    ) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

export function isWorkshopIndexable(
  environment: WorkshopMetadataEnvironment,
): boolean {
  return environment.runtimeEnvironment === 'production'
    && resolveWorkshopPublicOrigin(environment.publicSiteOrigin) !== undefined;
}

export function createWorkshopRootMetadata(
  environment: WorkshopMetadataEnvironment,
  locale: Locale = DEFAULT_LOCALE,
): Metadata {
  const metadataBase = resolveWorkshopPublicOrigin(environment.publicSiteOrigin);
  const indexable = isWorkshopIndexable(environment);

  return {
    ...(metadataBase ? { metadataBase } : {}),
    // Override inherited iframe policy for native login without cross-site referrers.
    referrer: 'same-origin',
    title: {
      default: translate(messages, locale, 'metadata.workshopName'),
      template: translate(messages, locale, 'metadata.titleTemplate'),
    },
    description: translate(messages, locale, 'metadata.workshopDescription'),
    applicationName: translate(messages, locale, 'metadata.workshopName'),
    openGraph: workshopOpenGraphSite(locale),
    robots: indexable
      ? { index: true, follow: true }
      : { index: false, follow: false, noarchive: true },
  };
}

function workshopOpenGraphSite(locale: Locale) {
  return { siteName: translate(messages, locale, 'metadata.workshopName'), ...openGraphLocale(locale) };
}

/**
 * A public Workshop page rendered in `locale`. With a canonical public origin
 * it names its own locale's address as canonical and every locale as an
 * `hreflang` alternate, English being `x-default`; without one it names no
 * address at all. A child's `openGraph` replaces the root's, so the site and
 * locale are repeated here.
 */
export function createWorkshopPageMetadata(
  environment: WorkshopMetadataEnvironment,
  pathname: string,
  locale: Locale,
  metadata: Pick<Metadata, 'title' | 'description'>,
): Metadata {
  const origin = resolveWorkshopPublicOrigin(environment.publicSiteOrigin);
  const addresses = origin ? absoluteLocaleAlternates(pathname, locale, origin) : undefined;
  const openGraph = {
    ...workshopOpenGraphSite(locale),
    ...(typeof metadata.title === 'string' ? { title: metadata.title } : {}),
    ...(metadata.description ? { description: metadata.description } : {}),
    ...(addresses ? { url: addresses.canonical } : {}),
  };
  return {
    ...metadata,
    ...(addresses ? { alternates: addresses } : {}),
    openGraph,
  };
}

function absoluteLocaleAlternates(pathname: string, locale: Locale, origin: URL) {
  const { canonical, languages } = localeAlternates(pathname, locale, '/workshop');
  // The metadata renderers can treat URL objects as bases for the current request path.
  return {
    canonical: new URL(canonical, origin).href,
    languages: Object.fromEntries(
      Object.entries(languages).map(([language, path]) => [language, new URL(path, origin).href]),
    ),
  };
}
