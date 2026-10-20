'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { useEffect } from 'react';

import { postEmbedError } from '@daoyuan/catalog/embed/ui/modal-bridge';
import { EmbedStatus } from '@daoyuan/catalog/embed/ui/status';
import { Button } from '@daoyuan/ui/button';
import { CircleAlert } from 'lucide-react';

import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { useWorkshopRouteFailureId } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopModalEntryEmbedError({
  error,
  unstable_retry,
}: Readonly<{
  error: Error & { digest?: string };
  unstable_retry: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const failureId = useWorkshopRouteFailureId(error, 'registry', 'render_embed_entry');
  useEffect(() => {
    postEmbedError('Workshop embed failed', '/workshop/embed/error');
  }, [error]);

  return (
    <EmbedStatus
      canonicalPath="/workshop/embed/error"
      icon={<CircleAlert strokeWidth={1.5} />}
      title={translateCopy("workshopmodalentryembederror.thisWorkshopEntryCouldNotBeOpened")}
      description={translateCopy("workshopmodalentryembederror.youCanContinueBrowsingTheOriginalPage")}
      action={(
        <Button type="button" onClick={unstable_retry}>
          {translateCopy("workshopembedaccessgate.tryAgain")}
        </Button>
      )}
      details={<WorkshopFailureDetails failureId={failureId} operation="render_embed_entry" />}
    />
  );
}
