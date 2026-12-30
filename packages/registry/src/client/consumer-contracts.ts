import * as z from 'zod';

import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  type PublicThumbnailV1,
} from '@daoyuan/registry/domain/contracts';
import type {
  ConsumerCollectionScope,
  ConsumerDirectoryItemV1,
  ConsumerDirectoryPageV1,
  ConsumerExactReleasePageV1,
  ConsumerPackagePageV1,
  ConsumerPublisherPageV1,
} from '@daoyuan/registry/domain/public-index-query';
import type {
  ConsumerReleaseAssetPageV1,
  ConsumerReleaseContentV1,
  ConsumerReleaseContentViewV1,
  ConsumerReleaseEntryDetail,
  ConsumerReleaseEntryPageV1,
  ConsumerReleaseReadmePageV1,
  ConsumerReleaseStyleDetail,
  ConsumerReleaseStylePageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import type { WorkshopRegistrySnapshotAcceptance } from './snapshot-client';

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

export type WorkshopConsumerRegistryQueryV1 = z.infer<
  typeof workshopConsumerRegistryQuerySchemaV1
>;
export type WorkshopConsumerRegistryQueryResultV1 =
  | {
    kind: 'directory';
    projection: ConsumerDirectoryPageV1;
  }
  | {
    kind: 'publisher';
    projection: ConsumerPublisherPageV1;
  }
  | {
    kind: 'latest-package';
    projection: ConsumerPackagePageV1;
  }
  | {
    kind: 'exact-release';
    projection: ConsumerExactReleasePageV1;
  }
  | {
    kind: 'not-found';
    resource: 'publisher' | 'package' | 'release';
  };

export type WorkshopConsumerRegistryErrorCodeV1 =
  | 'REGISTRY_NOT_READY'
  | 'QUERY_INVALID'
  | 'INTERNAL';

/**
 * Deliberately states no `_tag`: the only query failure that is reported,
 * `INTERNAL`, is an unknown defect, and Sentry groups those by their exception.
 */
export class WorkshopConsumerRegistryQueryError extends Error {
  readonly code = 'WORKSHOP_CONSUMER_REGISTRY_QUERY_FAILED' as const;

  constructor(
    readonly workerCode: WorkshopConsumerRegistryErrorCodeV1,
    options?: ErrorOptions,
    readonly diagnostic?: Readonly<{
      queryKind: WorkshopConsumerRegistryQueryV1['kind'] | 'collection' | 'package-cover' | 'package-name';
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
  /**
   * Reads the loaded Index at once, for a page that renders from it. Throws a
   * filed query error before the session is ready or when the read fails.
   */
  collection(scope: ConsumerCollectionScope): readonly ConsumerDirectoryItemV1[];
  packageCover(packageId: string): PublicThumbnailV1 | null;
  packageName(packageId: string): string | null;
}>;

export type WorkshopConsumerReleaseContentViewResultV1 =
  | Readonly<{ kind: 'entries'; projection: ConsumerReleaseEntryPageV1 }>
  | Readonly<{ kind: 'assets'; projection: ConsumerReleaseAssetPageV1 }>
  | Readonly<{ kind: 'readme'; projection: ConsumerReleaseReadmePageV1 }>
  | Readonly<{ kind: 'styles'; projection: ConsumerReleaseStylePageV1 }>
  | Readonly<{
    kind: 'entry-detail';
    projection: ConsumerReleaseEntryDetail;
  }>
  | Readonly<{
    kind: 'style-detail';
    projection: ConsumerReleaseStyleDetail;
  }>;

export type WorkshopConsumerReleaseContentRequestOptions = Readonly<{
  signal?: AbortSignal;
}>;

export type WorkshopConsumerReleaseContentErrorCodeV1 =
  | 'SNAPSHOT_EXPIRED'
  | 'RELEASE_NOT_FOUND'
  | 'RELEASE_DOCUMENT_INVALID'
  | 'CONTENT_NOT_LOADED'
  | 'QUERY_INVALID'
  | 'CLIENT_PROFILE_LIMIT_EXCEEDED'
  | 'INTERNAL';

/**
 * `workerCode` is what the reader of a release may do next. `reason` is what
 * failed: a document that did not arrive, did not verify or could not be
 * projected are separate failures behind one `RELEASE_DOCUMENT_INVALID`.
 */
export class WorkshopConsumerReleaseContentError extends Error {
  readonly _tag = 'WorkshopConsumerReleaseContentError' as const;
  readonly code = 'WORKSHOP_CONSUMER_RELEASE_CONTENT_FAILED' as const;
  readonly reason: string;
  declare readonly stage?: 'fetch' | 'verify' | 'project' | 'query';

  constructor(
    readonly workerCode: WorkshopConsumerReleaseContentErrorCodeV1,
    options?: ErrorOptions & Readonly<{
      reason?: string;
      stage?: 'fetch' | 'verify' | 'project' | 'query';
    }>,
    readonly diagnostic?: Readonly<{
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
      viewKind?: ConsumerReleaseContentViewV1['kind'];
      offset?: number;
    }>,
  ) {
    super('Workshop release content could not be loaded', options);
    this.name = 'WorkshopConsumerReleaseContentError';
    this.reason = options?.reason ?? workerCode;
    if (options?.stage !== undefined) this.stage = options.stage;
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
    view: ConsumerReleaseContentViewV1,
    options?: WorkshopConsumerReleaseContentRequestOptions,
  ): Promise<WorkshopConsumerReleaseContentViewResultV1>;
}>;

export type WorkshopConsumerRegistrySnapshotSourceV1 = WorkshopRegistrySnapshotAcceptance['source'];

export type WorkshopConsumerRegistryPinnedBytesV1 = Readonly<{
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
  /** The copyable details of the reported failure, the same facts its event carries. */
  failure?: WorkshopFailureDetailsData | null;
  /** Why the current directory could not be checked while the last known good one is shown. */
  refreshFailure?: WorkshopFailureDetailsData | null;
  registrySnapshotSource: WorkshopConsumerRegistrySnapshotSourceV1 | null;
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
  /** One card's manifest from the pinned, unexpired Index, or null when it lists none for that version. */
  cardManifest(coreVersion: string): Promise<PublishedCardManifest | null>;
}>;
