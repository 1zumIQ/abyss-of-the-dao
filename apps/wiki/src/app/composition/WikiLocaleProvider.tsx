'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';

export function WikiLocaleProvider({
  children,
  initialLocale,
}: Readonly<{ children: ReactNode; initialLocale: Locale }>) {
  const router = useRouter();
  return (
    <LocaleProvider initialLocale={initialLocale} localeAddress="" onLocaleChange={router.refresh}>
      {children}
    </LocaleProvider>
  );
}
