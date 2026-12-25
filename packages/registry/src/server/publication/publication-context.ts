import 'server-only';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type {
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from '@daoyuan/publication/server/persistence';
import type {
  WorkshopBlobPlatformPort,
  WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';

import type { RegistryPublicationPersistence } from './persistence';

type RegistryPublicationCardManifestLoader = () => Promise<readonly unknown[]>;

/** Dependencies shared by every Registry publication workflow in this directory. */
export type RegistryPublicationContext<Transaction> = Readonly<{
  registryPersistence: RegistryPublicationPersistence<Transaction>;
  publicationPersistence: Pick<WorkshopPublicationPersistence<Transaction>,
    | 'readRegistryHandoffFence'
    | 'assertCurrentAttempt'
    | 'readFinalization'
    | 'lockCurrentEligibility'
    | 'lockFinalization'
    | 'relockFinalization'
    | 'finalizeReleasePostCas'
    | 'recordFailure'
  >;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  currentPointerStore: WorkshopRegistryCurrentPointerStorePort;
  signingKeys: DymodSigningKeyring;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
  loadCardManifests: RegistryPublicationCardManifestLoader;
  deferCleanupOutbox: ((outboxIds: readonly string[]) => void) | undefined;
  generateId: () => string;
  now: () => string;
  /** Parsed, canonical Registry content base URL. */
  contentBaseUrl: string;
}>;
