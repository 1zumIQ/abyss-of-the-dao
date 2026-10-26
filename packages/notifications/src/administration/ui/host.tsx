'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { createNotificationAdministrationClient, type NotificationAdministrationClient } from './client';
import type { NotificationAdministrationHost } from './host-contract';

type NotificationAdministration = Readonly<{
  host: NotificationAdministrationHost;
  client: NotificationAdministrationClient;
}>;

const NotificationAdministrationContext = createContext<NotificationAdministration | null>(null);

export function NotificationAdministrationHostProvider({ host, children }: Readonly<{
  host: NotificationAdministrationHost;
  children: ReactNode;
}>) {
  const value = useMemo(() => ({ host, client: createNotificationAdministrationClient(host) }), [host]);
  return <NotificationAdministrationContext value={value}>{children}</NotificationAdministrationContext>;
}

export function useNotificationAdministration(): NotificationAdministration {
  const value = useContext(NotificationAdministrationContext);
  if (value === null) {
    throw new Error('Notification administration must be used within NotificationAdministrationHostProvider');
  }
  return value;
}
