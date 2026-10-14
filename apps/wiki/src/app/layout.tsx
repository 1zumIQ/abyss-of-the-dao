import { LocaleProvider } from '@daoyuan/i18n/react';
import type { Metadata, Viewport } from 'next';
import { Noto_Sans_SC, Noto_Serif_SC } from 'next/font/google';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { ThemeProvider } from '@daoyuan/ui/theme';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client/ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider';
import { RuntimeChrome } from '@/modules/catalog/preferences/ui/RuntimeChrome';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client/UserPreferencesProvider';
import { ToastProvider } from '@/shared/ui/ToastProvider';
import { CatalogClientComposition } from './composition/CatalogClientComposition';
import { WikiMobileShell } from './composition/WikiMobileShell';
import { WikiScrollbarCompatibility } from './composition/WikiScrollbarCompatibility';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning/policy';
import { WikiPlatformAnalytics } from '#wiki/provider/analytics';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { WikiAgentKnowledgeWebMcp } from '@/modules/catalog/agent-knowledge/client/WikiAgentKnowledgeWebMcp';
import { WIKI_SITE_NAME } from '@/modules/catalog/publishing/metadata';
import './globals.css';

import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';
export { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';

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

export const metadata: Metadata = {
  metadataBase: resolveMetadataBaseUrl(),
  // Keep native form Origin in WebKit embeds while suppressing cross-site referrers.
  referrer: 'same-origin',
  title: WIKI_SITE_NAME,
  description: 'Explore Daoyuan characters, portraits and lore across game versions, with search, filters and sharing.',
  icons: {
    icon: '/favicon.ico',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let agentKnowledgeEnabled = false;
  try {
    agentKnowledgeEnabled = isAgentFriendlyEnabled(process.env);
  } catch {
    // Invalid configuration must fail closed instead of exposing Agent tools.
  }

  return (
    <html
      lang="en"
      className={`${notoSans.variable} ${notoSerif.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body>
        <LocaleProvider>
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
                      </RouteModalCoordinatorProvider>
                    </ModalInteractionProvider>
                  </CatalogClientComposition>
                </UserPreferencesProvider>
              </NuqsAdapter>
            </ToastProvider>
          </ThemeProvider>
        </LocaleProvider>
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
}
