'use client';

import type { ReactNode } from 'react';
import { normalizeAuthReturnToLocation } from '@daoyuan/auth/contracts';
import { NotificationProvider } from '@daoyuan/notifications/ui/notification-center';

import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

export function WorkshopNotificationProvider({ children }: { children: ReactNode }) {
  const { snapshot, openSettings, facade } = useWorkshopBrowserAuth();
  const scope = snapshot.session?.sessionKey ?? null;
  return (
    <NotificationProvider auth={{
      loading: scope === null && snapshot.status === 'unknown',
      scope,
      onRequireLogin: () => {
        openSettings(normalizeAuthReturnToLocation(window.location) ?? '/workshop');
      },
      onSessionExpired: () => facade.expireSession(),
    }}>
      {children}
    </NotificationProvider>
  );
}
