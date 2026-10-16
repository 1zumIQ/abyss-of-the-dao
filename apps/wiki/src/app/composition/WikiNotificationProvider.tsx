'use client';

import type { ReactNode } from 'react';
import { NotificationProvider } from '@daoyuan/notifications/ui/notification-center';

import { useAuth } from '@/modules/auth/client/AuthProvider';

export function WikiNotificationProvider({ children }: { children: ReactNode }) {
  const { session, status, requireSession, expireSession } = useAuth();
  const scope = session?.sessionKey ?? null;
  return (
    <NotificationProvider
      mobileMediaQuery="(max-width: 45rem)"
      auth={{
        loading: scope === null && (status === 'unknown' || status === 'loading'),
        scope,
        onRequireLogin: () => { void requireSession(); },
        onSessionExpired: () => expireSession(),
      }}
    >
      {children}
    </NotificationProvider>
  );
}
