'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

import { useState } from 'react';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';

import type {
  WorkshopPreviewContextValue,
} from './WorkshopPreviewProvider';
import { presentWorkshopPreviewUiMessage } from './workshop-preview-failure-messages';

export type WorkshopPreviewFailureNoticesProps = Pick<
  WorkshopPreviewContextValue,
  'registry' | 'actionError'
>;

export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
}: WorkshopPreviewFailureNoticesProps) {
  const t = useTranslations(localPreviewMessages);
  const { locale } = useLocale();
  const registryError = registry.status === 'unavailable'
    ? registry.error
    : null;

  const [dismissed, setDismissed] = useState<readonly [typeof registryError, typeof actionError] | null>(null);
  const errors = [registryError, actionError].filter((error) => error !== null);
  if (!errors.length) {
    if (dismissed !== null) setDismissed(null);
    return null;
  }
  if (dismissed?.[0] === registryError && dismissed?.[1] === actionError) return null;
  return (
    <WorkshopNotice
      floating
      role="alert"
      onDismiss={() => setDismissed([registryError, actionError])}
      dismissLabel={t("dismiss_preview_notice")}
      label={t("preview_status")}
      title={registryError ? t("preview_directory_temporarily_unavailable") : t("preview_action_incomplete")}
      tone="warning"
    >
      {errors
        .map((error) => presentWorkshopPreviewUiMessage(error.message, locale))
        .join(locale === 'zh' ? '；' : ' ')}
      {errors.map((error, index) => (
        <WorkshopFailureDetails
          key={index}
          failureId={error.failureId}
          code={error.diagnosticCode ?? error.code}
          stage={error.stage}
          profileViolation={error.profileViolation ?? null}
        />
      ))}
    </WorkshopNotice>
  );
}
