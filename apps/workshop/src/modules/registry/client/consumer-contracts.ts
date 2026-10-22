import { z } from 'zod';

import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
} from '@/modules/registry/domain';
import {
  consumerDirectoryPageEnvelopeSchemaV1,
  consumerExactReleasePageEnvelopeSchemaV1,
  consumerPackagePageEnvelopeSchemaV1,
  consumerPublisherPageEnvelopeSchemaV1,
} from '@/modules/registry/domain';
import type {
  ConsumerReleaseAssetPageV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseEntryDetailPageV1,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseReadmePageV1,
  ConsumerReleaseStyleDetailPageV1,
  ConsumerReleaseStylePageV1,
} from '@/modules/registry/domain/release-document-presentation';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from './snapshot-failure';

export const workshopConsumerRegistryQuerySchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('directory'),
      query: packageListQueryCodec.currentSchema,
    }),
    z.object({
      kind: z.literal('publisher'),
      publisherId: z.string().min(1).max(512),
      query: publisherPackageListQueryCodec.currentSchema,
    }),
    z.object({
      kind: z.literal('latest-package'),
      packageId: z.string().min(1).max(512),
    }),
    z.object({
      kind: z.literal('exact-release'),
      packageId: z.string().min(1).max(512),
      version: z.string().min(1).max(64),
    }),
  ],
);

export const workshopConsumerRegistryQueryResultSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      kind: z.literal('directory'),
      projection: consumerDirectoryPageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('publisher'),
      projection: consumerPublisherPageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('latest-package'),
      projection: consumerPackagePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('exact-release'),
      projection: consumerExactReleasePageEnvelopeSchemaV1,
    }),
    z.object({
      kind: z.literal('not-found'),
      resource: z.enum(['publisher', 'package', 'release']),
    }),
  ],
);

export type WorkshopConsumerRegistryQueryV1 = z.infer<
  typeof workshopConsumerRegistryQuerySchemaV1
>;
export type WorkshopConsumerRegistryQueryResultV1 = z.infer<
  typeof workshopConsumerRegistryQueryResultSchemaV1
>;

export type WorkshopConsumerRegistryErrorCodeV1 =
  | 'REGISTRY_NOT_READY'
  | 'QUERY_INVALID'
  | 'INTERNAL';

export class WorkshopConsumerRegistryQueryError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_REGISTRY_QUERY_FAILED' as const;

  constructor(
    readonly workerCode: WorkshopConsumerRegistryErrorCodeV1,
    options?: ErrorOptions,
    readonly diagnostic?: Readonly<{
      queryKind: WorkshopConsumerRegistryQueryV1['kind'];
      packageCount?: number;
      cardManifestCount?: number;
      indexBytes?: number;
    }>,
  ) {
    super('Workshop consumer Registry query failed', options);
    this.name = 'WorkshopConsumerRegistryQueryError';
  }
}

export type WorkshopConsumerRegistryClient = Readonly<{
  query(
    query: WorkshopConsumerRegistryQueryV1,
  ): Promise<WorkshopConsumerRegistryQueryResultV1>;
}>;

export type WorkshopConsumerReleaseContentViewV1 =
  | Readonly<{ kind: 'entries'; offset: number }>
  | Readonly<{ kind: 'assets'; offset: number }>
  | Readonly<{ kind: 'styles'; offset: number }>
  | Readonly<{ kind: 'readme'; offset: number }>
  | Readonly<{ kind: 'entry-detail'; entryId: string; offset: number; collection?: 'opening-presets' }>
  | Readonly<{ kind: 'style-detail'; path: string; offset: number }>;

export type WorkshopConsumerReleaseContentViewResultV1 =
  | Readonly<{ kind: 'entries'; projection: ConsumerReleaseEntryPageV1 }>
  | Readonly<{ kind: 'assets'; projection: ConsumerReleaseAssetPageV1 }>
  | Readonly<{ kind: 'readme'; projection: ConsumerReleaseReadmePageV1 }>
  | Readonly<{ kind: 'styles'; projection: ConsumerReleaseStylePageV1 }>
  | Readonly<{
    kind: 'entry-detail';
    projection: ConsumerReleaseEntryDetailPageV1;
  }>
  | Readonly<{
    kind: 'style-detail';
    projection: ConsumerReleaseStyleDetailPageV1;
  }>;

export type WorkshopConsumerReleaseContentRequestOptions = Readonly<{
  signal?: AbortSignal;
}>;

export type WorkshopConsumerReleaseContentErrorCodeV1 =
  | 'REGISTRY_NOT_READY'
  | 'SNAPSHOT_EXPIRED'
  | 'RELEASE_NOT_FOUND'
  | 'RELEASE_DOCUMENT_INVALID'
  | 'CONTENT_NOT_LOADED'
  | 'QUERY_INVALID'
  | 'CLIENT_PROFILE_LIMIT_EXCEEDED'
  | 'INTERNAL';

export class WorkshopConsumerReleaseContentError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_RELEASE_CONTENT_FAILED' as const;

  constructor(
    readonly workerCode: WorkshopConsumerReleaseContentErrorCodeV1,
    options?: ErrorOptions,
    readonly diagnostic?: Readonly<{
      stage: 'fetch' | 'verify' | 'project' | 'query';
      packageId: string;
      version: string;
      documentBytes: number;
      entryCount?: number;
      worldbookEntryCount?: number;
      characterEntryCount?: number;
      regexEntryCount?: number;
      openingPresetCount?: number;
      styleCount?: number;
      assetCount?: number;
      cachedDocumentCount?: number;
      cachedBytes?: number;
      pendingDocumentCount?: number;
      pendingBytes?: number;
      deadlineMs?: number;
      viewKind?: WorkshopConsumerReleaseContentViewV1['kind'];
      offset?: number;
    }>,
  ) {
    super('Workshop release content could not be loaded', options);
    this.name = 'WorkshopConsumerReleaseContentError';
  }
}

export class WorkshopConsumerReleaseContentCancelledError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_RELEASE_CONTENT_CANCELLED' as const;

  constructor(options?: ErrorOptions) {
    super('Workshop release content request was cancelled', options);
    this.name = 'WorkshopConsumerReleaseContentCancelledError';
  }
}

export type WorkshopConsumerReleaseContentClient = Readonly<{
  matchesEntries(packageId: string, version: string, query: string, signal: AbortSignal): Promise<boolean>;
  open(
    packageId: string,
    version: string,
    options?: WorkshopConsumerReleaseContentRequestOptions,
  ): Promise<ConsumerReleaseContentV1>;
  query(
    packageId: string,
    version: string,
    view: WorkshopConsumerReleaseContentViewV1,
    options?: WorkshopConsumerReleaseContentRequestOptions,
  ): Promise<WorkshopConsumerReleaseContentViewResultV1>;
}>;

export type WorkshopConsumerRegistrySnapshotSourceV1 =
  | 'current'
  | 'last-known-good';

export type WorkshopConsumerRegistryPinnedBytesV1 = Readonly<{
  source: WorkshopConsumerRegistrySnapshotSourceV1;
  descriptorBytes: Uint8Array;
  indexBytes: Uint8Array;
}>;

export type WorkshopConsumerRegistrySessionStatus =
  | 'loading'
  | 'ready'
  | 'failed'
  | 'expired';

export type WorkshopConsumerRegistrySessionSnapshot = Readonly<{
  status: WorkshopConsumerRegistrySessionStatus;
  failureReason: WorkshopRegistrySnapshotFailureReason | null;
  failureId?: string | null;
  registrySnapshotSource: WorkshopConsumerRegistrySnapshotSourceV1 | null;
  readOnly: boolean;
}>;

export type WorkshopConsumerRegistrySessionPort = Readonly<{
  consumerRegistry: WorkshopConsumerRegistryClient;
  releaseContent: WorkshopConsumerReleaseContentClient;
  getSnapshot(): WorkshopConsumerRegistrySessionSnapshot;
  getServerSnapshot(): WorkshopConsumerRegistrySessionSnapshot;
  subscribe(listener: () => void): () => void;
  connect(): () => void;
  retry(): Promise<boolean>;
  copyPinnedBytesForPreview(): Promise<WorkshopConsumerRegistryPinnedBytesV1>;
}>;
