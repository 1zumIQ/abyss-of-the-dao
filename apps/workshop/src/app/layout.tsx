import { LocaleProvider } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { Noto_Sans_SC, Noto_Serif_SC } from 'next/font/google';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';

import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { THEME_STORAGE_KEY, ThemeProvider } from '@daoyuan/ui/theme';
import { ToastProvider } from '@daoyuan/ui/toast';
import { EmbedThemeBootstrap } from '@daoyuan/catalog/embed/ui/theme-bootstrap';

import { createWorkshopRootMetadata } from '@/app/workshop/_lib/workshop-metadata';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import './globals.css';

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

export const metadata: Metadata = createWorkshopRootMetadata({
  publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
  runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
});

export default function WorkshopRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${notoSans.variable} ${notoSerif.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <EmbedThemeBootstrap storageKey={THEME_STORAGE_KEY} />
        <LocaleProvider>
          <ThemeProvider>
            <ToastProvider>
              <NuqsAdapter>
                {children}
                <ScrollToTopOnNavigation />
              </NuqsAdapter>
            </ToastProvider>
          </ThemeProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
