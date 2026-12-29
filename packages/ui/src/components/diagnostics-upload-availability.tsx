'use client';

import { createContext, useContext, type ReactNode } from 'react';

/** Whether this deployment can send diagnostics; false until an app says so. */
const DiagnosticsUploadAvailableContext = createContext(false);

/**
 * Declares, once near an app's root, whether its deployment can send
 * diagnostics. Failure surfaces below offer the upload switch only when it can.
 */
export function DiagnosticsUploadAvailability({ available, children }: Readonly<{
  available: boolean;
  children?: ReactNode;
}>) {
  return <DiagnosticsUploadAvailableContext.Provider value={available}>{children}</DiagnosticsUploadAvailableContext.Provider>;
}

/** Whether the deployment can send diagnostics, as the nearest availability declares. */
export function useDiagnosticsUploadAvailable(): boolean {
  return useContext(DiagnosticsUploadAvailableContext);
}
