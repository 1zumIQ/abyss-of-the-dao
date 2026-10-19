'use client';
import { messages } from '@/app/composition/route-messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect } from 'react';
import {
  EmbedModalBridge,
  postEmbedError,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import { EmbedCloseSurface } from '@/modules/catalog/modal/embed/client/EmbedCloseSurface';

export default function EmbedError({
  error,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const t = useTranslations(messages);
  useEffect(() => {
    console.error(error);
    postEmbedError('Wiki embed failed', '/embed/error');
  }, [error]);

  return (
    <EmbedModalBridge canonicalPath="/embed/error">
      <EmbedCloseSurface
        title={t('embedUnavailable')}
        description={t('hostPageAvailable')}
      />
    </EmbedModalBridge>
  );
}
