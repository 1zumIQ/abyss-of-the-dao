import { render, type RenderOptions } from '@testing-library/react';
import type { ReactNode } from 'react';

import { NotificationProvider } from '@daoyuan/notifications/ui/notification-center';

/** The notification owner for isolated pages and headers rendered without the App root. */
export function TestNotificationProvider({ children }: { children: ReactNode }) {
  return (
    <NotificationProvider auth={{
      loading: false,
      scope: null,
      onRequireLogin: () => undefined,
      onSessionExpired: () => undefined,
    }}>
      {children}
    </NotificationProvider>
  );
}

export function renderWithNotificationOwner(node: ReactNode, options: RenderOptions = {}) {
  const { wrapper: Wrapper, ...renderOptions } = options;
  return render(node, {
    ...renderOptions,
    wrapper: ({ children }) => (
      <TestNotificationProvider>
        {Wrapper ? <Wrapper>{children}</Wrapper> : children}
      </TestNotificationProvider>
    ),
  });
}
