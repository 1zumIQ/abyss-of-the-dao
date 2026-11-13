'use client';
import { useEffect } from 'react';

import { installWorkshopHistoryTracker } from '@daoyuan/workshop-client/browser/session-history-tracker';

/** Marks Workshop SPA entries from the first render, before any navigation they must describe. */
export function WorkshopHistoryTracker() {
  useEffect(() => {
    installWorkshopHistoryTracker(window);
  }, []);
  return null;
}
