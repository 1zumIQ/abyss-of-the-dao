import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { parseLocale, translate, type Locale } from '@daoyuan/i18n/core';
import { AppEntranceBootstrap, AppEntranceOverlay, AppEntranceStylesBootstrap } from '@daoyuan/ui/app-entrance';
import { ThemeProvider } from '@daoyuan/ui/theme';
import { ToastProvider } from '@daoyuan/ui/toast';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { WikiPlatformAnalytics } from '#wiki/provider/analytics';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { WIKI_SITE_NAME, wikiOpenGraphSite } from '@/platform/publishing/metadata';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import { CatalogClientComposition } from './CatalogClientComposition';
import { WikiLocaleProvider } from './WikiLocaleProvider';
import { WikiScrollbarCompatibility } from './WikiScrollbarCompatibility';
import { messages } from './route-messages';
import '../globals.css';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The metadata every Wiki document starts from. */
export function wikiDocumentMetadata(params: Promise<{ locale: string }>): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) return {};

    return {
      metadataBase: resolveMetadataBaseUrl(),
      // Keep native form Origin in WebKit embeds while suppressing cross-site referrers.
      referrer: 'same-origin',
      title: WIKI_SITE_NAME,
      description: translate(messages, locale, 'siteDescription'),
      // Canonical and hreflang alternates belong to each page: a layout's would
      // be inherited by every page that names none of its own.
      openGraph: wikiOpenGraphSite(locale),
      icons: {
        icon: '/favicon.ico',
        apple: '/apple-touch-icon.png',
      },
    };
  }));
}

export const WIKI_DOCUMENT_VIEWPORT: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

/**
 * The document of both root layouts, the site's and the embeds': its entrance,
 * locale, theme, account and catalog clients. What only a site page shows (its
 * shell, notifications, route modals) belongs to the site's root layout, so an
 * embed, a cold document inside another site, does not load it.
 */
export function WikiDocument({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html
      lang={locale}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body>
        <AppEntranceStylesBootstrap />
        <style>{process.env.DAOYUAN_APP_ENTRANCE_CSS}</style>
        <AppEntranceBootstrap />
        <AppEntranceOverlay
          brand={<>{translate(messages, locale, 'siteBrand')}<em>WIKI</em></>}
          label={translate(messages, locale, 'loadingSite')}
          stages={{
            resources: translate(messages, locale, 'loadingStageResources'),
            startup: translate(messages, locale, 'loadingStageStartup'),
            content: translate(messages, locale, 'loadingStageContent'),
          }}
        />
        <WikiLocaleProvider initialLocale={locale}>
          <ThemeProvider>
            <ToastProvider>
              <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
                <CatalogClientComposition>{children}</CatalogClientComposition>
              </UserPreferencesProvider>
            </ToastProvider>
          </ThemeProvider>
        </WikiLocaleProvider>
        <WikiPlatformAnalytics />
        <WikiScrollbarCompatibility />
      </body>
    </html>
  );
}
