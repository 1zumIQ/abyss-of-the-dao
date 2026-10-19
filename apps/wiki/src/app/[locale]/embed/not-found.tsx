'use client';

import { messages } from '@/app/composition/route-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  EmbedModalBridge,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import { EmbedCloseSurface } from '@/modules/catalog/modal/embed/client/EmbedCloseSurface';

export default function EmbedNotFound() {
  const t = useTranslations(messages);
  return (
    <EmbedModalBridge canonicalPath="/embed/not-found">
      <EmbedCloseSurface
        title={t('embedNotFound')}
        description={t('embedNotFoundDescription')}
      />
    </EmbedModalBridge>
  );
}
