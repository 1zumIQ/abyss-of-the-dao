import { FeedbackStatus } from '@daoyuan/ui/feedback';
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

  const errors = [registryError, actionError].filter((error) => error !== null);
  return (
    <FeedbackStatus
      label="预览状态"
      message={errors.length ? errors.map((error) => error.message).join('；') : null}
      summary={registryError ? '预览目录暂不可用' : '预览操作未完成'}
      tone="warning"
    >
      {errors.map((error, index) => (
        <WorkshopFailureDetails key={index} failureId={error.failureId} code={error.code} stage={error.stage} />
      ))}
    </FeedbackStatus>
  );
}
