import 'server-only';

import type { RegistryPublicationRequestKind } from './persistence';

export type RegistryMetadataPublicationRequestKind = Exclude<
  RegistryPublicationRequestKind,
  'release_published'
>;

export type RegistryMetadataQueueDrainResult =
  | Readonly<{ status: 'empty' }>
  | Readonly<{
      status: 'blocked';
      requestId: string;
      kind: RegistryPublicationRequestKind;
      reason: 'release_workflow' | 'active_writer';
      leaseExpiresAt: string | null;
    }>
  | Readonly<{
      status: 'succeeded';
      requestId: string;
      kind: RegistryMetadataPublicationRequestKind;
      generation: string;
      changed: boolean;
      recovery: 'committed' | 'recovered';
      /** Exact serialized-queue observation after this request finalized. */
      hasMore: boolean;
    }>
  | Readonly<{
      status: 'failed' | 'reconciliation_required';
      /** In-memory diagnostic only; never part of the durable Queue message or ledger. */
      cause?: unknown;
      requestId: string;
      kind: RegistryMetadataPublicationRequestKind;
      failure: Readonly<{
        code: string;
        phase: 'prepare' | 'compose' | 'publish_objects' | 'sign' | 'switch_pointer' | 'reconcile';
        retryable: boolean;
      }>;
    }>;

export type RegistryMetadataQueueBlockedResult = Extract<
  RegistryMetadataQueueDrainResult,
  { status: 'blocked' }
>;

/** Names the serialized-queue head that blocked a multi-step drain. */
export class RegistryMetadataQueueBlockedError extends Error {
  constructor(
    readonly blocked: RegistryMetadataQueueBlockedResult,
    options?: ErrorOptions,
  ) {
    super(
      `Registry metadata queue is blocked by ${blocked.kind} request `
      + `${blocked.requestId} (${blocked.reason}, lease `
      + `${blocked.leaseExpiresAt ?? 'none'})`,
      options,
    );
    this.name = 'RegistryMetadataQueueBlockedError';
  }
}

/**
 * The owner-aligned consumer for public Registry metadata mutations. Release
 * requests remain owned by their Workflow because its core and Registry
 * ledgers must finalize in one transaction.
 */
export interface WorkshopRegistryMetadataQueueDrainer {
  drainNextMetadataRequest(): Promise<RegistryMetadataQueueDrainResult>;
}
