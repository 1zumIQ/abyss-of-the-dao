'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import { X } from 'lucide-react';

import { WorkshopHeaderActions } from './WorkshopHeaderActions';
import { WorkshopTavernConnectionBadge } from './WorkshopTavernConnectionBadge';
import {
  workshopTavernConnectionLabel,
  type WorkshopTavernConnectionStatus,
} from './workshop-tavern-connection-presentation';

const mobileStatusClass: Record<WorkshopTavernConnectionStatus, string> = {
  unavailable: 'c-workshop-tavern-control__status--connecting',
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const summary = workshopTavernConnectionLabel(status, locale);
  const closeLabel = dismissible === true
    ? translateCopy("workshoptavernsessioncontrols.closeWorkshop")
    : status === 'ready' || status === 'invalidated'
      ? translateCopy("workshoptavernsessioncontrols.localChangesAreBeingAppliedWorkshopCannotBeClosed")
      : translateCopy("workshoptavernsessioncontrols.workshopCannotBeClosedYet");
  const mobileCloseLabel = summary
    ? `${summary.label}，${closeLabel}`
    : closeLabel;

  return (
    <>
      <div className="c-workshop-header__tavern-controls">
        <WorkshopTavernConnectionBadge status={status} />
      </div>
      <WorkshopHeaderActions>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={closeLabel}
          title={closeLabel}
          disabled={dismissible !== true}
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </Button>
      </WorkshopHeaderActions>
      <MobileShellTopBarActions>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="c-mobile-topbar__action c-workshop-tavern-control"
          aria-label={mobileCloseLabel}
          title={mobileCloseLabel}
          disabled={dismissible !== true}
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
    </>
  );
}
