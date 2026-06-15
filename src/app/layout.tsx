import type { Metadata, Viewport } from 'next';
import { Noto_Sans_SC, Noto_Serif_SC } from 'next/font/google';
import { UserPreferencesProvider } from '../components/UserPreferencesProvider';
import { DEFAULT_VERSION_KEY } from '../config/versions';
import '../styles.css';

const notoSansSC = Noto_Sans_SC({
  subsets: ['latin'],
  weight: ['400', '500', '700', '900'],
  display: 'swap',
  variable: '--font-noto-sans-sc',
});

const notoSerifSC = Noto_Serif_SC({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  display: 'swap',
  variable: '--font-noto-serif-sc',
});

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
    <html lang="zh-CN" className={`${notoSansSC.variable} ${notoSerifSC.variable}`}>
      <body>
        <UserPreferencesProvider initialVersion={DEFAULT_VERSION_KEY}>
          {children}
          {modal}
        </UserPreferencesProvider>
      </body>
    </html>
  );
}
