export type WorkshopTavernConnectionStatus =
  | 'unavailable'
  | 'connecting'
  | 'ready'
  | 'invalidated';

export type WorkshopTavernConnectionLabel = Readonly<{
  label: string;
  variant: 'secondary' | 'outline' | 'destructive';
}>;

export function workshopTavernConnectionLabel(
  status: WorkshopTavernConnectionStatus,
): WorkshopTavernConnectionLabel | null {
  switch (status) {
    case 'connecting':
      return { label: '连接 Tavern 中', variant: 'outline' };
    case 'ready':
      return { label: 'Tavern 已连接', variant: 'secondary' };
    case 'invalidated':
      return { label: 'Tavern 已失效', variant: 'destructive' };
    default:
      return null;
  }
}
