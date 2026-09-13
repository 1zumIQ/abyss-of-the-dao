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

// Modal 导航显式 scroll:false(背景滚动必须保持),跳过 /modal/* 两个方向
const MODAL_ROUTE_PREFIXES = ['/modal/'] as const;
// 所有路由 modal(character/lore/share,含 loading 壳)都渲染 aria-modal dialog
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
  description: '《道渊》多版本人物设定、图片、筛选与分享工具。',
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
      lang="zh-CN"
      className={`${notoSans.variable} ${notoSerif.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body>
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
        <WikiPlatformAnalytics />
        <WikiAgentKnowledgeWebMcp enabled={agentKnowledgeEnabled} />
        <WikiScrollbarCompatibility />
        {/* 路由 modal(拦截路由)打开时 URL 与 history.length 都变化,但背景滚动必须
            保持:浮层存在(role=dialog)即视为 modal 打开,跳过滚顶 */}
        <ScrollToTopOnNavigation
          skipPathnamePrefixes={MODAL_ROUTE_PREFIXES}
          skipWhenSelector={MODAL_DIALOG_SELECTOR}
        />
      </body>
    </html>
  );
}
