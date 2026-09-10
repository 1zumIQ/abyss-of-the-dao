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

  return (
    <>
      {registryError ? (
        <WorkshopNotice role="alert" tone="warning">
          {registryError.message}
          <WorkshopFailureDetails failureId={registryError.failureId} code={registryError.code} stage={registryError.stage} />
        </WorkshopNotice>
      ) : null}
      {actionError ? (
        <WorkshopNotice role="alert" tone="warning">
          {actionError.message}
          <WorkshopFailureDetails failureId={actionError.failureId} code={actionError.code} stage={actionError.stage} />
        </WorkshopNotice>
      ) : null}
    </>
  );
}
