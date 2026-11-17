import 'server-only';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type {
  ClassifiedPublicationWorkflowFailure,
  PackageReleasePrivateData,
} from '@daoyuan/publication/domain';
import type {
  PublicationExecutionFenceV1,
} from '@daoyuan/publication/domain/attempt';
import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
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
  publicationPersistence: Pick<WorkshopPublicationPersistence<Transaction>,
    | 'readRegistryHandoffFence'
    | 'assertCurrentAttempt'
    | 'readFinalization'
    | 'lockCurrentEligibility'
    | 'lockFinalization'
    | 'finalizeReleasePostCas'
    | 'recordFailure'
  >;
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
