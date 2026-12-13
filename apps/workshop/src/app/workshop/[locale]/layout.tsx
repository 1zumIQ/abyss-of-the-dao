import { parseLocale, SUPPORTED_LOCALES, translate } from '@daoyuan/i18n/core';
import type { Metadata } from 'next';
import { Noto_Sans_SC, Noto_Serif_SC } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';

import { AppEntranceBootstrap, AppEntranceOverlay, AppEntranceStylesBootstrap } from '@daoyuan/ui/app-entrance';
import { ScrollToTopOnNavigation } from '@daoyuan/ui/scroll-to-top-on-navigation';
import { THEME_STORAGE_KEY, ThemeProvider } from '@daoyuan/ui/theme';
import { ToastProvider } from '@daoyuan/ui/toast';
import { EmbedThemeBootstrap } from '@daoyuan/modal/embed/ui/theme-bootstrap';

import { createWorkshopRootMetadata } from '@/app/workshop/_lib/workshop-metadata';
import { WorkshopLocaleProvider } from '@/app/workshop/_components/WorkshopLocaleProvider';
import { WorkshopImageAdapterProvider } from '@/platform/image/client/provider';
import { messages } from '@/app/workshop/_lib/application-messages';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import '../../globals.css';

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

export function generateMetadata({ params }: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();
    return createWorkshopRootMetadata({
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
    }, locale);
  }));
}

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default function WorkshopRootLayout({ children, params }: Readonly<{
  children: ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  return runPromise(Effect.gen(function* () {
    const locale = parseLocale((yield* portStep(() => params)).locale);
    if (!locale) notFound();

    return (
      <html lang={locale} className={`${notoSans.variable} ${notoSerif.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
        <body>
          <AppEntranceStylesBootstrap />
          <style>{process.env.DAOYUAN_APP_ENTRANCE_CSS}</style>
          <EmbedThemeBootstrap storageKey={THEME_STORAGE_KEY} />
          <AppEntranceBootstrap />
          <AppEntranceOverlay
            brand={<>{translate(messages, locale, 'entrance.brand')}<em>{translate(messages, locale, 'entrance.product')}</em></>}
            label={translate(messages, locale, 'entrance.loading')}
            stages={{
              resources: translate(messages, locale, 'entrance.stage.resources'),
              startup: translate(messages, locale, 'entrance.stage.startup'),
              content: translate(messages, locale, 'entrance.stage.content'),
            }}
          />
          <WorkshopLocaleProvider initialLocale={locale}>
            <ThemeProvider>
              <ToastProvider limit={5}>
                <NuqsAdapter>
                  <WorkshopImageAdapterProvider>
                    {children}
                  </WorkshopImageAdapterProvider>
                  <ScrollToTopOnNavigation />
                </NuqsAdapter>
              </ToastProvider>
            </ThemeProvider>
          </WorkshopLocaleProvider>
        </body>
      </html>
    );
  }));
}
