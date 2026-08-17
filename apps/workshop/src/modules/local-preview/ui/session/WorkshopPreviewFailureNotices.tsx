import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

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
        </WorkshopNotice>
      ) : null}
      {actionError ? (
        <WorkshopNotice role="alert" tone="warning">
          {actionError.message}
        </WorkshopNotice>
      ) : null}
    </>
  );
}
