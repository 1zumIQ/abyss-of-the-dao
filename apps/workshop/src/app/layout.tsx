import type { Metadata } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';

import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { THEME_STORAGE_KEY, ThemeProvider } from '@daoyuan/ui/theme';
import { EmbedThemeBootstrap } from '@daoyuan/catalog/embed/ui/theme-bootstrap';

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
        <EmbedThemeBootstrap storageKey={THEME_STORAGE_KEY} />
        <ThemeProvider>
          <NuqsAdapter>
            {children}
            <ScrollToTopOnNavigation />
          </NuqsAdapter>
        </ThemeProvider>
      </body>
    </html>
  );
}
