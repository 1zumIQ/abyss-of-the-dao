'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { WORKSHOP_EMBED_NOT_FOUND_PATH } from '@daoyuan/content/workshop-identity';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { FileQuestion } from 'lucide-react';

export default function WorkshopModalEntryEmbedNotFound() {
  const translateCopy = useTranslations(messages);
  return (
    <EmbedStatus
      canonicalPath={WORKSHOP_EMBED_NOT_FOUND_PATH}
      icon={<FileQuestion strokeWidth={1.5} />}
      title={translateCopy("workshopmodalentryembednotfound.workshopEntryNotFound")}
      description={translateCopy("workshopmodalentryembednotfound.thisReleaseOrEntryDoesNotExistOrDoes")}
    />
  );
}
