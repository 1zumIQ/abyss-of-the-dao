import 'server-only';

import type { WorkshopDymodSigningConfiguration } from '@daoyuan/domain/dymod/signing';
import { readWorkshopDymodSigningConfiguration } from '@/platform/dymod-keys/signing-config';
import {
  PUBLICATION_BUILD_PROFILE_V4,
  type PublicationBuildProfile,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicStoreIdentityForEnvironment,
  type PublicationEnvironment,
  type PublicationPublicStoreIdentity,
} from '@daoyuan/publication/domain/shared';
import {
  resolveWorkshopR2RuntimeConfig,
} from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';
import type { WorkshopRuntimeDatabaseConfig } from '@daoyuan/database/workshop/contract';

import {
  resolveWorkshopPublicationRuntimeConfiguration,
  type WorkshopPublicationRuntimeConfiguration,
} from './runtime-config';
import { assertWorkshopPublicationSigningKeyIsolation } from './runtime-key-isolation';

type WorkshopPublicationPlanSelection = Readonly<{
  environment: PublicationEnvironment;
  trustDomain: PublicationEnvironment;
  activeKeyId: string;
  publicStoreIdentity: PublicationPublicStoreIdentity;
  publicOrigin: string;
  buildProfile: PublicationBuildProfile;
}>;

type WorkshopResolvedPublicationRuntimeComponents = Readonly<{
  publication: WorkshopPublicationRuntimeConfiguration;
  database: WorkshopRuntimeDatabaseConfig;
  blob: ReturnType<typeof resolveWorkshopR2RuntimeConfig>;
  signing: WorkshopDymodSigningConfiguration;
  planSelection: WorkshopPublicationPlanSelection;
}>;

export function resolveWorkshopPublicationRuntimeComponents(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopResolvedPublicationRuntimeComponents {
  const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopR2RuntimeConfig(environment);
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
      buildProfile: PUBLICATION_BUILD_PROFILE_V4,
    }),
  });
}

let planSelection: WorkshopPublicationPlanSelection | undefined;

export function getWorkshopPublicationPlanSelection():
WorkshopPublicationPlanSelection {
  planSelection ??= resolveWorkshopPublicationRuntimeComponents().planSelection;
  return planSelection;
}
