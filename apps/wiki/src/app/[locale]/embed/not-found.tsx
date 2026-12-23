'use client';

import { messages } from '@/app/composition/route-messages';
import { WIKI_EMBED_NOT_FOUND_PATH } from '@daoyuan/embed/protocol/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { FileQuestion } from 'lucide-react';

export default function EmbedNotFound() {
  const t = useTranslations(messages);
  return (
    <EmbedStatus
      canonicalPath={WIKI_EMBED_NOT_FOUND_PATH}
      icon={<FileQuestion strokeWidth={1.5} />}
      title={t('embedNotFound')}
      description={t('embedNotFoundDescription')}
    />
  );
}
