'use client';

import { Button } from '@daoyuan/ui/button';

import { StatePanel } from '@/modules/shell/static-ui';

export interface WorkshopRouteErrorProps {
  title: string;
  description: string;
  actionLabel: string;
  retry: () => void;
}

export function WorkshopRouteError({
  title,
  description,
  actionLabel,
  retry,
}: Readonly<WorkshopRouteErrorProps>) {
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <StatePanel
        title={title}
        description={description}
        action={(
          <Button type="button" onClick={retry}>
            {actionLabel}
          </Button>
        )}
      />
    </div>
  );
}
