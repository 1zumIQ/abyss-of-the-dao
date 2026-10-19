'use client';

import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

export function WorkshopLocaleProvider({ children, initialLocale }: Readonly<{
  children: ReactNode;
  initialLocale: Locale;
}>) {
  const router = useRouter();
  return (
    <LocaleProvider initialLocale={initialLocale} onLocaleChange={router.refresh}>
      {children}
    </LocaleProvider>
  );
}
