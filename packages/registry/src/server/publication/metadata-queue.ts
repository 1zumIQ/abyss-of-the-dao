import 'server-only';

import type { RegistryPublicationRequestKind } from './persistence';

export const REGISTRY_REDRIVE_PAGE_SIZE = 32;

export type RegistryMetadataPublicationRequestKind = Exclude<
  RegistryPublicationRequestKind,
  'release_published'
>;

export type RegistryQueueWriteResult =
  | Readonly<{ status: 'unchanged'; refreshRequestId?: string }>
  | Readonly<{
      status: 'succeeded';
      requestId: string;
      kind: RegistryPublicationRequestKind;
      generation: string;
      recovery: 'committed' | 'recovered';
    }>
  | Readonly<{
      status: 'failed';
      requestId: string;
      kind: RegistryPublicationRequestKind;
      cause: unknown;
      failure: Readonly<{ code: string; phase: string; retryable: boolean }>;
    }>;

export interface WorkshopRegistryQueueWriter {
  /** Resolve a possibly committed pointer before selecting another request or reading the head. */
  recoverReadySnapshot(): Promise<RegistryQueueWriteResult>;
  publishRequest(requestId: string): Promise<RegistryQueueWriteResult>;
  readPendingRequestIds(afterRequestId?: string): Promise<readonly string[]>;
}
