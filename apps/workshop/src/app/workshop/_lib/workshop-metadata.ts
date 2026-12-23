import type { Metadata } from 'next';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { localeAlternates, openGraphLocale } from '@daoyuan/i18n/routing';
import { parseHttpsOrigin } from '@daoyuan/schema/origin';

import { messages } from '@/app/workshop/_lib/application-messages';

/**
 * The robots policy of every page outside the public catalog: a layout states
 * it for its whole route group, whether the page answers with content or with a
 * sign-in shell. Access control is separate and never depends on it.
 */
export const WORKSHOP_UNLISTED_METADATA = {
  robots: { index: false, follow: false, noarchive: true },
} as const satisfies Metadata;

export interface WorkshopMetadataEnvironment {
  publicSiteOrigin?: string;
  runtimeEnvironment?: string;
}

export function isWorkshopIndexable(
  environment: WorkshopMetadataEnvironment,
): boolean {
  return environment.runtimeEnvironment === 'production'
    && parseHttpsOrigin(environment.publicSiteOrigin) !== null;
}

export function createWorkshopRootMetadata(
  environment: WorkshopMetadataEnvironment,
  locale: Locale = DEFAULT_LOCALE,
): Metadata {
  const metadataBase = parseHttpsOrigin(environment.publicSiteOrigin);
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
    ...(indexable ? { robots: { index: true, follow: true } } : WORKSHOP_UNLISTED_METADATA),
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
  publicSiteOrigin: string | undefined,
  pathname: string,
  locale: Locale,
  metadata: Pick<Metadata, 'title' | 'description'>,
): Metadata {
  const origin = parseHttpsOrigin(publicSiteOrigin);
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
