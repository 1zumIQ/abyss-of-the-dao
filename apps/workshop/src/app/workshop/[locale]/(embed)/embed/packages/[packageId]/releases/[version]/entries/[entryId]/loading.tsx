'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';
import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/loading"
      title={translateCopy("loadingWorkshopEntry")}
      description={translateCopy("verifyingTheReleaseAndEntryContent")}
      busy
    />
  );
}
