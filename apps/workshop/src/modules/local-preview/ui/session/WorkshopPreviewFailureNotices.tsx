'use client';

import { useState } from 'react';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';

import type {
  WorkshopPreviewContextValue,
} from './WorkshopPreviewProvider';

export type WorkshopPreviewFailureNoticesProps = Pick<
  WorkshopPreviewContextValue,
  'registry' | 'actionError'
>;

export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
}: WorkshopPreviewFailureNoticesProps) {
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
      dismissLabel="关闭预览提示"
      label="预览状态"
      title={registryError ? '预览目录暂不可用' : '预览操作未完成'}
      tone="warning"
    >
      {errors.map((error) => error.message).join('；')}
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
