'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  MobileShellSession,
  type MobileShellMenuItem,
  type MobileShellStatusRegistration,
  type MobileShellStatusTone,
} from '@daoyuan/ui/mobile-shell';
import { X } from 'lucide-react';
import { useMemo } from 'react';

import { HeaderActions } from './HeaderActions';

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
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.connecting"), variant: 'outline' };
    case 'ready':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.connected"), variant: 'secondary' };
    case 'failed':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.connectionFailed"), variant: 'destructive' };
    case 'invalidated':
      return { label: translate(messages, locale, "workshoptavernconnectionlabel.connectionExpired"), variant: 'destructive' };
    default:
      return null;
  }
}

/** Beside the page's own status the session's state is shortened, so both fit the title column. */
const mobileShortLabelKey = {
  unavailable: null,
  connecting: 'workshoptavernconnectionlabel.short.connecting',
  ready: 'workshoptavernconnectionlabel.short.connected',
  failed: 'workshoptavernconnectionlabel.short.failed',
  invalidated: 'workshoptavernconnectionlabel.short.expired',
} as const satisfies Record<TavernConnectionStatus, keyof typeof messages.en | null>;

const mobileStatusTone: Record<TavernConnectionStatus, MobileShellStatusTone> = {
  unavailable: 'neutral',
  connecting: 'neutral',
  ready: 'accent',
  failed: 'danger',
  invalidated: 'danger',
};

const mobileStatusClass: Record<TavernConnectionStatus, string> = {
  unavailable: 'c-workshop-tavern-control__status--connecting',
  connecting: 'c-workshop-tavern-control__status--connecting',
  ready: 'c-workshop-tavern-control__status--ready',
  failed: 'c-workshop-tavern-control__status--failed',
  invalidated: 'c-workshop-tavern-control__status--invalidated',
};

export function TavernSessionControls({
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
  const summaryLabel = summary?.label;
  const closeLabel = dismissible === true
    ? translateCopy("workshoptavernsessioncontrols.closeWorkshop")
    : status === 'ready' || status === 'invalidated'
      ? translateCopy("workshoptavernsessioncontrols.applyingChangesWorkshopCannotBeClosed")
      : translateCopy("workshoptavernsessioncontrols.workshopCannotBeClosedYet");
  // A connected session that cannot be dismissed is applying local changes; say so instead of "connected".
  const applying = dismissible !== true && (status === 'ready' || status === 'invalidated');
  const statusLabel = applying ? translateCopy("workshoptavernconnectionlabel.applyingChanges") : summary?.label;
  const mobileCloseLabel = statusLabel
    ? translateCopy("workshoptavernsessioncontrols.statusThenClose", { value1: statusLabel, value2: closeLabel })
    : closeLabel;
  const shortKey = applying ? 'workshoptavernconnectionlabel.short.applying' : mobileShortLabelKey[status];
  const shortLabel = shortKey ? translateCopy(shortKey) : undefined;
  const mobileStatus = useMemo<MobileShellStatusRegistration | undefined>(() => (summary ? {
    label: statusLabel ?? summary.label,
    shortLabel,
    tone: applying ? 'warning' : mobileStatusTone[status],
    indicator: true,
  } : undefined), [applying, shortLabel, status, statusLabel, summary?.label]);
  // While a back link holds the lead, Close Workshop leads the menu in gold with the session's state at its end.
  const mobileMenuItem = useMemo<MobileShellMenuItem>(() => ({
    kind: 'action',
    key: 'tavern-close-workshop',
    label: translateCopy("workshoptavernsessioncontrols.closeWorkshop"),
    ariaLabel: mobileCloseLabel,
    icon: X,
    tone: 'accent',
    trailing: summaryLabel !== undefined ? (
      <>
        <span
          className="c-mobile-menu__trailing-dot"
          data-tone={applying ? 'warning' : mobileStatusTone[status]}
          aria-hidden="true"
        />
        {shortLabel ?? statusLabel}
      </>
    ) : undefined,
    disabled: dismissible !== true,
    onSelect: onDismiss,
  }), [applying, dismissible, mobileCloseLabel, onDismiss, shortLabel, status, statusLabel, summaryLabel, translateCopy]);
  const mobileControl = useMemo(() => (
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
          applying ? 'c-workshop-tavern-control__status--applying' : mobileStatusClass[status],
        )}
        aria-hidden="true"
      />
      <X aria-hidden="true" />
    </Button>
  ), [applying, dismissible, mobileCloseLabel, onDismiss, status]);

  return (
    <>
      <div className="c-workshop-header__tavern-controls">
        {summary ? (
          <Badge
            className="c-workshop-header__connection"
            data-state={applying ? 'applying' : status}
            variant={summary.variant}
          >
            {statusLabel}
          </Badge>
        ) : null}
      </div>
      <HeaderActions>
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
      </HeaderActions>
      <MobileShellSession control={mobileControl} menuItem={mobileMenuItem} status={mobileStatus} />
    </>
  );
}
