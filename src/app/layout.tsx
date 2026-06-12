import type { Metadata, Viewport } from 'next';
import '../styles.css';

export const metadata: Metadata = {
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
