'use client';

import { workshopTavernFailureDiagnosticSchemaV2 } from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import { reportWorkshopClientFailure } from '@/platform/observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@/platform/observability/support';
import {
  WorkshopTavernBridgeActionError,
  WorkshopTavernBridgeTransportError,
} from './errors';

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
  constructor(readonly code: WorkshopTavernClientRuntimeFailureCode, options?: ErrorOptions) {
    super(`Workshop Tavern client runtime failed: ${code}`, options);
    this.name = 'WorkshopTavernClientRuntimeError';
  }
}

/** One projection feeds both copyable details and the existing remote reporter. */
export function describeWorkshopTavernClientFailure(error: unknown): WorkshopFailureDetailsData {
  if (error instanceof WorkshopTavernBridgeActionError) {
    const parsed = workshopTavernFailureDiagnosticSchemaV2.safeParse(error.diagnostic);
    return {
      code: error.controllerCode,
      actionId: error.actionId,
      ...(parsed.success ? parsed.data : {}),
    };
  }
  if (error instanceof WorkshopTavernBridgeTransportError) {
    return { code: error.code, reason: error.reason, ...error.diagnostic };
  }
  if (error instanceof WorkshopTavernClientRuntimeError) return { code: error.code };
  return {};
}

export function reportWorkshopTavernClientFailure(
  error: unknown,
  operation: WorkshopTavernClientFailureOperation,
): string | null {
  const details = describeWorkshopTavernClientFailure(error);
  return reportWorkshopClientFailure(error, {
    subsystem: 'session',
    operation,
    ...(details.actionId == null ? {} : { actionId: details.actionId }),
    errorProjection: {
      kind: 'WorkshopTavernFailure',
      ...(details.code == null ? {} : { code: details.code }),
      ...(details.stage == null ? {} : { phase: details.stage }),
      ...(details.field == null ? {} : { field: details.field }),
      ...(details.reason == null ? {} : { reason: details.reason }),
      ...(details.providerStatus == null ? {} : { providerStatus: details.providerStatus }),
      ...(details.durationMs == null ? {} : { durationMs: details.durationMs }),
    },
  });
}
