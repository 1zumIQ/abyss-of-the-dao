import type { Metadata, Viewport } from 'next';
import '../styles.css';

function metadataBaseUrl(): URL {
  const rawUrl = process.env.NEXT_PUBLIC_SITE_URL
    || process.env.VERCEL_PROJECT_PRODUCTION_URL
    || process.env.VERCEL_URL
    || 'https://daoyuan.vercel.app';
  const url = rawUrl.startsWith('http://') || rawUrl.startsWith('https://') ? rawUrl : `https://${rawUrl}`;
  return new URL(url);
}

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl(),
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
