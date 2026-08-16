'use client';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import { X } from 'lucide-react';

import { WorkshopTavernConnectionBadge } from './WorkshopTavernConnectionBadge';
import {
  workshopTavernConnectionLabel,
  type WorkshopTavernConnectionStatus,
} from './workshop-tavern-connection-presentation';

const mobileStatusClass: Record<
  Exclude<WorkshopTavernConnectionStatus, 'unavailable'>,
  string
> = {
  connecting: 'c-workshop-tavern-control__status--connecting',
  ready: 'c-workshop-tavern-control__status--ready',
  failed: 'c-workshop-tavern-control__status--failed',
  invalidated: 'c-workshop-tavern-control__status--invalidated',
};

export function WorkshopTavernSessionControls({
  status,
  dismissible,
  onDismiss,
}: Readonly<{
  status: WorkshopTavernConnectionStatus;
  dismissible: boolean | undefined;
  onDismiss(): void;
}>) {
  if (status === 'unavailable') return null;
  const summary = workshopTavernConnectionLabel(status);
  if (!summary) return null;

  const closeLabel = dismissible === false
    ? '正在应用本地更改，暂不能关闭 Workshop'
    : '关闭 Workshop';
  const mobileCloseLabel = dismissible === false
    ? `${summary.label}，正在应用本地更改，暂不能关闭 Workshop`
    : `${summary.label}，关闭 Workshop`;
  const hasModalControl = dismissible !== undefined;

  return (
    <>
      <div className="c-workshop-header__tavern-controls">
        <WorkshopTavernConnectionBadge status={status} />
        {hasModalControl ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={closeLabel}
            title={closeLabel}
            disabled={!dismissible}
            onClick={onDismiss}
          >
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {hasModalControl ? (
        <MobileShellTopBarActions>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="c-mobile-topbar__action c-workshop-tavern-control"
            aria-label={mobileCloseLabel}
            title={mobileCloseLabel}
            disabled={!dismissible}
            onClick={onDismiss}
          >
            <span
              className={cn(
                'c-workshop-tavern-control__status',
                mobileStatusClass[status],
              )}
              aria-hidden="true"
            />
            <X aria-hidden="true" />
          </Button>
        </MobileShellTopBarActions>
      ) : null}
    </>
  );
}
