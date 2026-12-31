import 'server-only';

import type { Metadata } from 'next';
import type { Locale } from '@daoyuan/i18n/core';
import { localeAlternates } from '@daoyuan/i18n/routing';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';
import { ogImageMetadata, ogImagePath } from '@daoyuan/sharing/domain';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

import { markdownPathOfPage } from '../markdown-pages';
import { WIKI_SITE_NAME, wikiOpenGraphSite } from '../metadata';
import { resolveMetadataBaseUrl } from './site-url';

const SITE_IMAGE = { path: ogImagePath({ kind: 'site', site: 'wiki' }), alt: WIKI_SITE_NAME };

/**
 * The address metadata of an indexable Wiki page rendered in `locale`: its own
 * locale's URL as canonical, every locale as an `hreflang` alternate with
 * English as `x-default`, its Markdown document while agent-friendly
 * publishing is enabled, and the Open Graph site, locale, URL and image, which
 * is the site's own card on a page about no single subject. A child segment's
 * `openGraph` replaces its parent's, so the site and locale are repeated
 * here. `pathname` is the public, unprefixed path.
 */
export function localizedPageMetadata(pathname: string, locale: Locale, image = SITE_IMAGE) {
  const { canonical, languages } = localeAlternates(pathname, locale);
  const documentPath = isAgentFriendlyEnabled(process.env) ? markdownPathOfPage(pathname) : null;
  const { openGraph, twitter } = ogImageMetadata(image, locale);
  return {
    alternates: {
      canonical,
      languages,
      ...(documentPath === null ? {} : {
        types: { 'text/markdown': absolutePublicUrl(resolveMetadataBaseUrl(), documentPath) },
      }),
    },
    openGraph: { ...wikiOpenGraphSite(locale), url: canonical, ...openGraph },
    twitter,
  } satisfies Pick<Metadata, 'alternates' | 'openGraph' | 'twitter'>;
}
