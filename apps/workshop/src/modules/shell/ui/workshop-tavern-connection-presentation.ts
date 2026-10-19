import { messages } from '@/modules/shell/ui/messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
export type WorkshopTavernConnectionStatus =
  | 'unavailable'
  | 'connecting'
  | 'ready'
  | 'failed'
  | 'invalidated';

export type WorkshopTavernConnectionLabel = Readonly<{
  label: string;
  variant: 'secondary' | 'outline' | 'destructive';
}>;

export function workshopTavernConnectionLabel(
  status: WorkshopTavernConnectionStatus, locale: Locale = DEFAULT_LOCALE,
): WorkshopTavernConnectionLabel | null {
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
