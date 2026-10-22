'use client';
import { messages } from '@/app/composition/route-messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { WikiRouteError } from '@/app/composition/WikiRouteError';

export default function ShareError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const t = useTranslations(messages);
  return (
    <main className="l-app-shell l-app-shell--standalone">
      <WikiRouteError
        title={t('shareUnavailable')}
        description={t('shareUnavailableDescription')}
        actionLabel={t('retry')}
        retry={unstable_retry}
        error={error}
        operation="render_share"
      />
    </main>
  );
}
