import 'server-only';

import {
  readWorkshopDymodSigningConfiguration,
  type WorkshopDymodSigningConfiguration,
} from '@/modules/dymod/server/signing-config';
import {
  PUBLICATION_BUILD_PROFILE_V1,
  type PublicationBuildProfileV1,
} from '@/modules/publication/domain/build-plan';
import {
  publicStoreIdentityForEnvironment,
  type PublicationEnvironment,
  type PublicationPublicStoreIdentity,
} from '@/modules/publication/domain/shared';
import {
  resolveWorkshopRuntimeBlobConfig,
  type WorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  type WorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';

import {
  resolveWorkshopPublicationRuntimeConfiguration,
  type WorkshopPublicationRuntimeConfiguration,
} from './runtime-config';
import { assertWorkshopPublicationSigningKeyIsolation } from './runtime-key-isolation';

export type WorkshopPublicationPlanSelection = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  activeKeyId: string;
  publicStoreIdentity: PublicationPublicStoreIdentity;
  publicOrigin: string;
  buildProfile: PublicationBuildProfileV1;
}>;

export type WorkshopResolvedPublicationRuntimeComponents = Readonly<{
  publication: WorkshopPublicationRuntimeConfiguration;
  database: WorkshopRuntimeDatabaseConfig;
  blob: WorkshopRuntimeBlobConfig;
  signing: WorkshopDymodSigningConfiguration;
  planSelection: WorkshopPublicationPlanSelection;
}>;

export function resolveWorkshopPublicationRuntimeComponents(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopResolvedPublicationRuntimeComponents {
  const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  const signing = readWorkshopDymodSigningConfiguration(environment);

  if (
    database.environment !== publication.environment
    || blob.environment !== publication.environment
    || signing.signingKeys.trustDomain !== publication.trustDomain
    || signing.trustedPublicKeys.trustDomain !== publication.trustDomain
  ) {
    throw new Error('Workshop publication runtime environment isolation is invalid');
  }
  assertWorkshopPublicationSigningKeyIsolation(signing.signingKeys, environment);

  return Object.freeze({
    publication,
    database,
    blob,
    signing,
    planSelection: Object.freeze({
      environment: publication.environment,
      trustDomain: publication.trustDomain,
      activeKeyId: signing.signingKeys.activeKeyId,
      publicStoreIdentity: publicStoreIdentityForEnvironment(publication.environment),
      publicOrigin: publication.publicOrigin,
      buildProfile: PUBLICATION_BUILD_PROFILE_V1,
    }),
  });
}

let planSelection: WorkshopPublicationPlanSelection | undefined;

export function getWorkshopPublicationPlanSelection():
WorkshopPublicationPlanSelection {
  planSelection ??= resolveWorkshopPublicationRuntimeComponents().planSelection;
  return planSelection;
}
