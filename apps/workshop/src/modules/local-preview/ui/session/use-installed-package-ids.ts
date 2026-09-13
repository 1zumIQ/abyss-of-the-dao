'use client';

import { useMemo } from 'react';
import { useWorkshopPreview } from './WorkshopPreviewProvider';

/** Applied packages only: an unapplied install plan is not an installation. */
export function useInstalledPackageIds(): ReadonlySet<string> {
  const { state } = useWorkshopPreview();
  return useMemo(() => new Set(state.projection.packages
    .filter((item) => item.actual)
    .map((item) => item.packageId)), [state.projection.packages]);
}
