'use client';
import { isWorkshopBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { useEffect } from 'react';

import { WORKSHOP_EMBED_ERROR_PATH } from '@daoyuan/content/workshop-identity';
import { postEmbedError } from '@daoyuan/modal/embed/ui/modal-bridge';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import { useRouteFailureDiagnostics } from '@daoyuan/ui/route-error';
import { CircleAlert } from 'lucide-react';

import { useWorkshopRouteFailureReporting } from '@daoyuan/workshop-observability/route-failure-reporting';

export default function WorkshopModalEntryEmbedError({
  error,
  unstable_retry,
}: Readonly<{
  error: Error & { digest?: string };
  unstable_retry: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const diagnostics = useRouteFailureDiagnostics(
    error,
    useWorkshopRouteFailureReporting('registry', 'render_embed_entry', isWorkshopBrowserReportingAvailable()),
  );
  useEffect(() => {
    postEmbedError('Workshop embed failed', WORKSHOP_EMBED_ERROR_PATH);
  }, [error]);

  return (
    <EmbedStatus
      canonicalPath={WORKSHOP_EMBED_ERROR_PATH}
      icon={<CircleAlert strokeWidth={1.5} />}
      tone="error"
      title={translateCopy("workshopmodalentryembederror.thisWorkshopEntryCouldNotBeOpened")}
      description={translateCopy("workshopmodalentryembederror.youCanContinueBrowsingTheOriginalPage")}
      action={(
        <Button type="button" onClick={unstable_retry}>
          {translateCopy("workshopembedaccessgate.tryAgain")}
        </Button>
      )}
      details={<DiagnosticsDisclosure report={diagnostics} />}
    />
  );
}
