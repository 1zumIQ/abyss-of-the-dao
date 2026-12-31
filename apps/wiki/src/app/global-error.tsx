'use client';
import { LocaleProvider, useLocale, useTranslations } from '@daoyuan/i18n/react';

import { messages } from './composition/route-messages';
import { WikiRouteError } from './composition/WikiRouteError';

import './document.css';

type WikiGlobalErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>;

export default function WikiGlobalError(props: WikiGlobalErrorProps) {
  return (
    <LocaleProvider>
      <GlobalErrorDocument {...props} />
    </LocaleProvider>
  );
}

function GlobalErrorDocument({ error, reset }: WikiGlobalErrorProps) {
  const { locale } = useLocale();
  const t = useTranslations(messages);
  return (
    <html lang={locale}>
      <body>
        <WikiRouteError
          title={t('wikiUnavailable')}
          description={t('pageDidNotFinishLoading')}
          actionLabel={t('retry')}
          retry={reset}
          error={error}
          operation="render_root"
        />
      </body>
    </html>
  );
}
