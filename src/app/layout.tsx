import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ModalInteractionProvider } from '../components/ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from '../components/RouteModalCoordinator';
import { RuntimeChrome } from '../components/RuntimeChrome';
import { UserPreferencesProvider } from '../components/UserPreferencesProvider';
import { ApplauseProvider } from '../components/ApplauseProvider';
import { AuthProvider } from '../components/AuthProvider';
import { ToastProvider } from '../components/ToastProvider';
import { DEFAULT_VERSION_KEY } from '@/modules/catalog/versioning';
import '../styles.css';

import { resolveMetadataBaseUrl } from '../config/site';
export { resolveMetadataBaseUrl };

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
              <ApplauseProvider>
                <AuthProvider>
                  <ModalInteractionProvider>
                    <RouteModalCoordinatorProvider>
                      {children}
                      {modal}
                      <RuntimeChrome />
                    </RouteModalCoordinatorProvider>
                  </ModalInteractionProvider>
                </AuthProvider>
              </ApplauseProvider>
            </UserPreferencesProvider>
          </NuqsAdapter>
        </ToastProvider>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
