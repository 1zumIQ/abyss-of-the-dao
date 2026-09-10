'use client';

import { reportCaughtWorkshopBrowserFailure } from '@/platform/observability';

export type WorkshopTavernClientFailureOperation =
  | 'connection_deadline'
  | 'dismissal_delivery'
  | 'handshake_delivery'
  | 'port_message_decoding'
  | 'port_message_identity'
  | 'port_message_sequencing'
  | 'port_messageerror'
  | 'tavern_apply_prepared'
  | 'tavern_cancel_prepared'
  | 'tavern_capture_snapshot'
  | 'tavern_prepare_apply'
  | 'window_message_decoding'
  | 'window_message_identity'
  | 'window_message_sequencing'
  | 'window_messageerror';

export type WorkshopTavernClientRuntimeFailureCode =
  | 'connection-timeout'
  | 'port-message-invalid'
  | 'port-message-mismatched'
  | 'port-message-out-of-order'
  | 'port-messageerror'
  | 'window-message-invalid'
  | 'window-message-mismatched'
  | 'window-message-out-of-order'
  | 'window-messageerror';

export class WorkshopTavernClientRuntimeError extends Error {
  constructor(readonly code: WorkshopTavernClientRuntimeFailureCode) {
    super(`Workshop Tavern client runtime failed: ${code}`);
    this.name = 'WorkshopTavernClientRuntimeError';
  }
}

export function reportWorkshopTavernClientFailure(
  error: unknown,
  operation: WorkshopTavernClientFailureOperation,
): string | null {
  return reportCaughtWorkshopBrowserFailure(error, {
    subsystem: 'tavern_bridge',
    operation,
  });
}
