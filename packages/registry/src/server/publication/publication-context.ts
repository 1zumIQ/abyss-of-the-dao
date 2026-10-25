import 'server-only';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type {
  ClassifiedPublicationWorkflowFailure,
  PackageReleasePrivateData,
  PublicationExecutionFenceV1,
  PublicationFailureV1,
  PublicationWorkflowFailureRecordV1,
  PublicationWorkflowPublishRegistryResult,
} from '@daoyuan/publication/domain';
import type {
  PublicationFinalizationRead,
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from '@daoyuan/publication/server/persistence';
import type {
  WorkshopBlobPlatformPort,
  WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';

import type { RegistryPublicationPersistence } from './persistence';
import type { RegistryReleaseDocumentPublicationPort } from './release-document-projector';

type RegistryPublicationCardManifestLoader = () => Promise<readonly unknown[]>;

export type WorkshopRegistryPublicationBusinessPort =
RegistryReleaseDocumentPublicationPort & Readonly<{
  parseExecutionFence(input: unknown): PublicationExecutionFenceV1;
  parseFailure(input: unknown): PublicationFailureV1;
  parseRecoveredRegistryResult(
    input: unknown,
  ): PublicationWorkflowPublishRegistryResult & Readonly<{
    recovery: 'recovered';
  }>;
  parseFailureRecord(input: unknown): PublicationWorkflowFailureRecordV1;
  parsePublishRegistryResult(
    input: unknown,
  ): PublicationWorkflowPublishRegistryResult;
  classifyFinalizationFailure(
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  projectPackageRelease(
    read: PublicationFinalizationRead,
    publishedAt: string,
  ): PackageReleasePrivateData;
}>;

/** Dependencies shared by every Registry publication workflow in this directory. */
export type RegistryPublicationContext<Transaction> = Readonly<{
  registryPersistence: RegistryPublicationPersistence<Transaction>;
  publicationPersistence: WorkshopPublicationPersistence<Transaction>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  currentPointerStore: WorkshopRegistryCurrentPointerStorePort;
  signingKeys: DymodSigningKeyring;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
  loadCardManifests: RegistryPublicationCardManifestLoader;
  publicationBusiness: WorkshopRegistryPublicationBusinessPort;
  deferCleanupOutbox: ((outboxId: string) => void) | undefined;
  generateId: () => string;
  now: () => string;
  /** Parsed, canonical Registry content base URL. */
  contentBaseUrl: string;
}>;
