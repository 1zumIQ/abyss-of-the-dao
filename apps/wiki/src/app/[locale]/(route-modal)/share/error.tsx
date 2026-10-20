'use client';
import { messages } from '@/app/composition/route-messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { PillButton } from '@/shared/ui/PillButton';

export default function ShareError({
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const t = useTranslations(messages);
  return (
    <main className="l-app-shell l-app-shell--standalone">
      <div className="c-state-view c-state-view--error">
        <p>{t('shareUnavailable')}</p>
        <PillButton type="button" onClick={() => unstable_retry()}>
          {t('retry')}</PillButton>
      </div>
    </main>
  );
}
