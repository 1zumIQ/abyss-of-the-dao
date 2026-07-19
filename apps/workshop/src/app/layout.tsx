import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { createWorkshopRootMetadata } from '@/app/workshop/_lib/workshop-metadata';

import './globals.css';

export const metadata: Metadata = createWorkshopRootMetadata({
  publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
  vercelEnvironment: process.env.VERCEL_ENV,
});

export default function WorkshopRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
