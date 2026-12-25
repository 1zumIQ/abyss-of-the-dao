'use client';
import { isWikiBrowserReportingAvailable } from '@/platform/observability/browser-reporting';
import { messages } from '@/app/composition/route-messages';
import { WIKI_EMBED_ERROR_PATH } from '@daoyuan/embed/protocol/messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect } from 'react';
import { postEmbedError } from '@daoyuan/modal/embed/ui/modal-bridge';
import { EmbedStatus } from '@daoyuan/modal/embed/ui/status';
import { Button } from '@daoyuan/ui/button';
import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';
import { useRouteFailureDiagnostics } from '@daoyuan/ui/route-error';
import { CircleAlert } from 'lucide-react';

import { useWikiRouteFailureReporting } from '@daoyuan/wiki-observability/client/route-failure';

export default function EmbedError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  const t = useTranslations(messages);
  const diagnostics = useRouteFailureDiagnostics(error, useWikiRouteFailureReporting('render_embed', isWikiBrowserReportingAvailable()));
  useEffect(() => {
    postEmbedError('Wiki embed failed', WIKI_EMBED_ERROR_PATH);
  }, [error]);

  return (
    <EmbedStatus
      canonicalPath={WIKI_EMBED_ERROR_PATH}
      icon={<CircleAlert strokeWidth={1.5} />}
      tone="error"
      title={t('embedUnavailable')}
      description={t('hostPageAvailable')}
      action={<Button type="button" onClick={unstable_retry}>{t('retry')}</Button>}
      details={<DiagnosticsDisclosure report={diagnostics} />}
    />
  );
}
