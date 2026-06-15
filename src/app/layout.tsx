import type { Metadata, Viewport } from 'next';
import { UserPreferencesProvider } from '../components/UserPreferencesProvider';
import { DEFAULT_VERSION_KEY } from '../config/versions';
import '../styles.css';

function configuredUrl(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function withScheme(value: string): string {
  return value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`;
}

export function resolveMetadataBaseUrl(): URL {
  const rawUrl = configuredUrl(process.env.NEXT_PUBLIC_SITE_URL)
    ?? (process.env.VERCEL_ENV === 'production'
      ? configuredUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL) ?? configuredUrl(process.env.VERCEL_URL)
      : configuredUrl(process.env.VERCEL_BRANCH_URL) ?? configuredUrl(process.env.VERCEL_URL) ?? configuredUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL))
    ?? 'https://daoyuan.vercel.app';

  return new URL(withScheme(rawUrl));
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBaseUrl(),
  title: '《道渊》人物小全',
  description: '《道渊》多版本人物设定、图片、筛选与分享工具。',
  icons: {
    icon: '/favicon.png',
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
    <html lang="zh-CN">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@400;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
          {children}
          {modal}
        </UserPreferencesProvider>
      </body>
    </html>
  );
}
