'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { MobileShellTopBarActions } from '@daoyuan/ui/mobile-shell';
import { X } from 'lucide-react';

import { WorkshopHeaderActions } from './WorkshopHeaderActions';

type TavernConnectionStatus =
  | 'unavailable'
  | 'connecting'
  | 'ready'
  | 'failed'
  | 'invalidated';

function connectionSummary(
  status: TavernConnectionStatus,
  locale: Locale,
): Readonly<{
  label: string;
  variant: 'secondary' | 'outline' | 'destructive';
}> | null {
  switch (status) {
    case 'connecting':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.connectingToTavern"), variant: 'outline' };
    case 'ready':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.tavernConnected"), variant: 'secondary' };
    case 'failed':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.tavernConnectionFailed"), variant: 'destructive' };
    case 'invalidated':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.tavernConnectionExpired"), variant: 'destructive' };
    default:
      return null;
  }
}

const mobileStatusClass: Record<TavernConnectionStatus, string> = {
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
  status: TavernConnectionStatus;
  dismissible: boolean | undefined;
  onDismiss(): void;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const summary = connectionSummary(status, locale);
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
        {summary ? (
          <Badge
            className="c-workshop-header__connection"
            data-state={status}
            variant={summary.variant}
          >
            {summary.label}
          </Badge>
        ) : null}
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
