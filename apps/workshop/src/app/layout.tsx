import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { ThemeProvider } from '@daoyuan/ui/theme';

import { createWorkshopRootMetadata } from '@/app/workshop/_lib/workshop-metadata';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import './globals.css';

export const metadata: Metadata = createWorkshopRootMetadata({
  publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
  runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
});

export default function WorkshopRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
