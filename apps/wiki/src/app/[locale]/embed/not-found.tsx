'use client';

import { messages } from '@/app/composition/route-messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { EmbedStatus } from '@daoyuan/content/embed/ui/status';
import { FileQuestion } from 'lucide-react';

export default function EmbedNotFound() {
  const t = useTranslations(messages);
  return (
    <EmbedStatus
      canonicalPath="/embed/not-found"
      icon={<FileQuestion strokeWidth={1.5} />}
      title={t('embedNotFound')}
      description={t('embedNotFoundDescription')}
    />
  );
}
