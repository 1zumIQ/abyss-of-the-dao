'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import { EmbedStatus } from '@daoyuan/catalog/embed/ui/status';

export default function WorkshopModalEntryEmbedLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <EmbedStatus
      canonicalPath="/workshop/embed/loading"
      title={translateCopy("loadingWorkshopEntry")}
      description={translateCopy("verifyingTheReleaseAndEntryContent")}
      busy
    />
  );
}
