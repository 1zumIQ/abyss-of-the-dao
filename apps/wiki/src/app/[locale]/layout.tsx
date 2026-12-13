import { parseLocale, SUPPORTED_LOCALES, translate } from '@daoyuan/i18n/core';
import type { Metadata, Viewport } from 'next';
import { Noto_Sans_SC, Noto_Serif_SC } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { AppEntranceBootstrap, AppEntranceOverlay, AppEntranceStylesBootstrap } from '@daoyuan/ui/app-entrance';
import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { ThemeProvider } from '@daoyuan/ui/theme';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from '@/features/modal/RouteModalCoordinatorProvider';
import { RuntimeChrome } from '@/features/preferences/RuntimeChrome';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ToastProvider } from '@daoyuan/ui/toast';
import { CatalogClientComposition } from '../composition/CatalogClientComposition';
import { WikiLocaleAddress } from '../composition/WikiLocaleAddress';
import { WikiLocaleProvider } from '../composition/WikiLocaleProvider';
import { WikiMobileShell } from '../composition/WikiMobileShell';
import { WikiScrollbarCompatibility } from '../composition/WikiScrollbarCompatibility';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { WikiPlatformAnalytics } from '#wiki/provider/analytics';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { WikiAgentKnowledgeWebMcp } from '@daoyuan/publishing/agent-knowledge/ui';
import { WIKI_SITE_NAME, wikiOpenGraphSite } from '@/platform/publishing/metadata';
import { messages } from '../composition/route-messages';
import '../globals.css';

import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

// Preserve background scroll for both directions of modal navigation.
const MODAL_ROUTE_PREFIXES = ['/modal/'] as const;
// Every route modal, including loading shells, renders an aria-modal dialog.
const MODAL_DIALOG_SELECTOR = '[role="dialog"][aria-modal="true"]';

const notoSans = Noto_Sans_SC({
  display: 'swap',
  fallback: ['PingFang SC', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
  preload: false,
  variable: '--font-noto-sans',
  weight: 'variable',
});
const notoSerif = Noto_Serif_SC({
  display: 'swap',
  fallback: ['Songti SC', 'STSong', 'Noto Serif CJK SC', 'SimSun', 'serif'],
  preload: false,
  variable: '--font-noto-serif',
  weight: 'variable',
});

export function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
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

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();

    let agentKnowledgeEnabled = false;
    try {
      agentKnowledgeEnabled = isAgentFriendlyEnabled(process.env);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Invalid configuration must fail closed instead of exposing Agent tools.
    } catch {}

    return (
      <html
        lang={locale}
        className={`${notoSans.variable} ${notoSerif.variable}`}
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
                <NuqsAdapter>
                  <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
                    <CatalogClientComposition>
                      <ModalInteractionProvider>
                        <RouteModalCoordinatorProvider>
                          <WikiMobileShell>
                            {children}
                          </WikiMobileShell>
                          <RuntimeChrome />
                          <WikiLocaleAddress locale={locale} />
                        </RouteModalCoordinatorProvider>
                      </ModalInteractionProvider>
                    </CatalogClientComposition>
                  </UserPreferencesProvider>
                </NuqsAdapter>
              </ToastProvider>
            </ThemeProvider>
          </WikiLocaleProvider>
          <WikiPlatformAnalytics />
          <WikiAgentKnowledgeWebMcp enabled={agentKnowledgeEnabled} />
          <WikiScrollbarCompatibility />
          {/* Modal navigation changes history while retaining background scroll. */}
          <ScrollToTopOnNavigation
            skipPathnamePrefixes={MODAL_ROUTE_PREFIXES}
            skipWhenSelector={MODAL_DIALOG_SELECTOR}
          />
        </body>
      </html>
    );
  }));
}
