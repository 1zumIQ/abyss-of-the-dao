'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedNotFound() {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/not-found"
      title={translateCopy("workshopmodalentryembednotfound.workshopEntryNotFound")}
      description={translateCopy("workshopmodalentryembednotfound.thisReleaseOrEntryDoesNotExistOrDoes")}
    />
  );
}
