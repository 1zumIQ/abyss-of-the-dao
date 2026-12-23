import 'server-only';

import type { Metadata } from 'next';
import type { Locale } from '@daoyuan/i18n/core';
import { localeAlternates } from '@daoyuan/i18n/routing';
import { absolutePublicUrl } from '@daoyuan/publishing/paths';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';

import { markdownPathOfPage } from '../markdown-pages';
import { wikiOpenGraphSite } from '../metadata';
import { resolveMetadataBaseUrl } from './site-url';

/**
 * The address metadata of an indexable Wiki page rendered in `locale`: its own
 * locale's URL as canonical, every locale as an `hreflang` alternate with
 * English as `x-default`, its Markdown document while agent-friendly
 * publishing is enabled, and the Open Graph site, locale and URL. A child
 * segment's `openGraph` replaces its parent's, so the site and locale are
 * repeated here. `pathname` is the public, unprefixed path.
 */
export function localizedPageMetadata(pathname: string, locale: Locale) {
  const { canonical, languages } = localeAlternates(pathname, locale);
  const documentPath = isAgentFriendlyEnabled(process.env) ? markdownPathOfPage(pathname) : null;
  return {
    alternates: {
      canonical,
      languages,
      ...(documentPath === null ? {} : {
        types: { 'text/markdown': absolutePublicUrl(resolveMetadataBaseUrl(), documentPath) },
      }),
    },
    openGraph: { ...wikiOpenGraphSite(locale), url: canonical },
  } satisfies Pick<Metadata, 'alternates' | 'openGraph'>;
}
