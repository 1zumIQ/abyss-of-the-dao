'use client';

import { useEffect } from 'react';

import { installWorkshopHistoryTracker } from './navigation-guard';

/** Marks Workshop SPA entries before an author can navigate into a draft. */
export function WorkshopHistoryTracker() {
  useEffect(() => {
    installWorkshopHistoryTracker(window);
  }, []);
  return null;
}
