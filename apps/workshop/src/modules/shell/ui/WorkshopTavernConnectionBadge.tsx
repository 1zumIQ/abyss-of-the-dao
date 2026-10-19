'use client';
import { useLocale } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';

export {
  workshopTavernConnectionLabel,
  type WorkshopTavernConnectionLabel,
  type WorkshopTavernConnectionStatus,
} from './workshop-tavern-connection-presentation';
import {
  workshopTavernConnectionLabel,
  type WorkshopTavernConnectionStatus,
} from './workshop-tavern-connection-presentation';

/**
 * Dependency-free Tavern connection presentation for the global header.
 * Local Preview owns observation of the bridge and supplies only its status.
 */
export function WorkshopTavernConnectionBadge({
  status,
}: Readonly<{
  status: WorkshopTavernConnectionStatus;
}>) {
  const { locale } = useLocale();
  const summary = workshopTavernConnectionLabel(status, locale);
  if (!summary) return null;
  return (
    <Badge
      className="c-workshop-header__connection"
      data-state={status}
      variant={summary.variant}
    >
      {summary.label}
    </Badge>
  );
}
