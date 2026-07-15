import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui';
import { RuntimeChrome } from '@/modules/catalog/preferences/ui';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ToastProvider } from '@/shared/ui';
import { CatalogClientComposition } from './composition/CatalogClientComposition';
import { DEFAULT_VERSION_KEY } from '@/modules/catalog/versioning';
import '../styles.css';

import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server';
export { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server';

export const metadata: Metadata = {
  metadataBase: resolveMetadataBaseUrl(),
  title: '《道渊》人物小全',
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
  modal,
}: {
  children: React.ReactNode;
  modal?: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@400;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <ToastProvider>
          <NuqsAdapter>
            <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
              <CatalogClientComposition>
                <ModalInteractionProvider>
                  <RouteModalCoordinatorProvider>
                    {children}
                    {modal}
                    <RuntimeChrome />
                  </RouteModalCoordinatorProvider>
                </ModalInteractionProvider>
              </CatalogClientComposition>
            </UserPreferencesProvider>
          </NuqsAdapter>
        </ToastProvider>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
