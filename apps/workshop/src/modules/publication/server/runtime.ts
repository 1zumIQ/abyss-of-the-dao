import 'server-only';

import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { getRun } from 'workflow/api';

import {
  assertDymodSigningKeysAreIndependent,
  readWorkshopDymodSigningConfiguration,
} from '@/modules/dymod/server';
import {
  readWorkshopIdentityKeyConfig,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  publicStoreIdentityForEnvironment,
  type PublicationBuildProfileV1,
  type PublicationEnvironment,
  type PublicationPublicStoreIdentity,
} from '@/modules/publication/domain';
import {
  createVercelBlobPlatform,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  withWorkshopDb,
} from '@/platform/database/server';

import {
  createDrizzleWorkshopPublicationCleanupPersistence,
} from './drizzle-cleanup-persistence';
import { createDrizzleWorkshopPublicationPersistence } from './drizzle-persistence';
import {
  createWorkshopPublicationCleanupService,
  type WorkshopPublicationCleanupService,
} from './cleanup-service';
import {
  createPublicationCryptoPort,
  createWorkshopPublicationService,
  type WorkshopPublicationAdministrationService,
  type WorkshopPublicationAdministrationMutationService,
  type WorkshopPublicationDispatchService,
  type WorkshopPublicationStepService,
} from './service';
import {
  resolveWorkshopPublicationRuntimeConfiguration,
} from './runtime-config';

export type WorkshopPublicationPlanSelection = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  activeKeyId: string;
  publicStoreIdentity: PublicationPublicStoreIdentity;
  publicOrigin: string;
  buildProfile: PublicationBuildProfileV1;
}>;

export type WorkshopPublicationRuntime = Readonly<{
  stepService: WorkshopPublicationStepService;
  dispatchService: WorkshopPublicationDispatchService;
  administrationService: WorkshopPublicationAdministrationService;
  administrationMutationService:
    WorkshopPublicationAdministrationMutationService<WorkshopDatabaseTransaction>;
  /** Safe approval-time selection; contains no token, key bytes, or connection string. */
  planSelection: WorkshopPublicationPlanSelection;
}>;

function secretBytes(key: { secretKey: { export(): string | Buffer } }): Uint8Array {
  const exported = key.secretKey.export();
  return typeof exported === 'string'
    ? Buffer.from(exported, 'utf8')
    : new Uint8Array(exported);
}

export function createWorkshopPublicationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationRuntime {
  const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  const signing = readWorkshopDymodSigningConfiguration(environment);
  const auth = readAuthSessionRuntimeConfig(environment);
  const identity = readWorkshopIdentityKeyConfig(environment);

  if (
    database.environment !== publication.environment
    || blob.environment !== publication.environment
    || signing.signingKeys.trustDomain !== publication.trustDomain
    || signing.trustedPublicKeys.trustDomain !== publication.trustDomain
  ) {
    throw new Error('Workshop publication runtime environment isolation is invalid');
  }

  assertDymodSigningKeysAreIndependent(signing.signingKeys, {
    authSession: auth.sessionSecret,
    discordSubjectLookup: [
      secretBytes(identity.discordSubjectLookup.active),
      ...identity.discordSubjectLookup.retained.map(secretBytes),
    ],
    publisher: secretBytes(identity.publisher),
  });

  const services = createWorkshopPublicationService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createVercelBlobPlatform(blob),
    crypto: createPublicationCryptoPort(signing),
  });
  const planSelection = Object.freeze<WorkshopPublicationPlanSelection>({
    environment: publication.environment,
    trustDomain: publication.trustDomain,
    activeKeyId: signing.signingKeys.activeKeyId,
    publicStoreIdentity: publicStoreIdentityForEnvironment(publication.environment),
    publicOrigin: publication.publicOrigin,
    buildProfile: PUBLICATION_BUILD_PROFILE_V1,
  });
  return Object.freeze({ ...services, planSelection });
}

let runtime: WorkshopPublicationRuntime | undefined;

/** Secrets and remote clients are composed only after an enabled runtime path is reached. */
export function getWorkshopPublicationRuntime(): WorkshopPublicationRuntime {
  runtime ??= createWorkshopPublicationRuntime();
  return runtime;
}

export function getWorkshopPublicationWorkflowStepService(): WorkshopPublicationStepService {
  return getWorkshopPublicationRuntime().stepService;
}

export function createWorkshopPublicationCleanupRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPublicationCleanupService {
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  if (database.environment !== blob.environment) {
    throw new Error('Workshop publication cleanup environment isolation is invalid');
  }
  return createWorkshopPublicationCleanupService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopPublicationCleanupPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createVercelBlobPlatform(blob),
    workflow: Object.freeze({
      async readStatus(workflowRunId) {
        return getRun(workflowRunId).status;
      },
    }),
  });
}

let cleanupRuntime: WorkshopPublicationCleanupService | undefined;

/** Cleanup composes no signing key and stays lazy behind the maintenance route. */
export function getWorkshopPublicationCleanupService():
WorkshopPublicationCleanupService {
  cleanupRuntime ??= createWorkshopPublicationCleanupRuntime();
  return cleanupRuntime;
}
