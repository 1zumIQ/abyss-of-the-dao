'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { useEffect } from 'react';

import { postEmbedError } from '@daoyuan/catalog/embed/ui/modal-bridge';

import {
  WorkshopEmbedStatus,
} from '@/modules/registry/ui/client/WorkshopEmbedStatus';

export default function WorkshopModalEntryEmbedError({
  error,
  unstable_retry,
}: Readonly<{
  error: Error & { digest?: string };
  unstable_retry: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  useEffect(() => {
    console.error(error);
    postEmbedError('Workshop embed failed', '/workshop/embed/error');
  }, [error]);

  return (
    <WorkshopEmbedStatus
      canonicalPath="/workshop/embed/error"
      title={translateCopy("workshopmodalentryembederror.thisWorkshopEntryCouldNotBeOpened")}
      description={translateCopy("workshopmodalentryembederror.youCanContinueBrowsingTheOriginalPage")}
      action={(
        <button
          className="c-workshop-embed-status__action"
          type="button"
          onClick={unstable_retry}
        >
          {translateCopy("workshopembedaccessgate.tryAgain")}</button>
      )}
    />
  );
}
