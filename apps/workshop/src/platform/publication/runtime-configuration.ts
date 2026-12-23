import 'server-only';

import type { WorkshopDymodSigningConfiguration } from '@daoyuan/domain/dymod/signing';
import { readWorkshopDymodSigningConfiguration } from '@/platform/dymod-keys/signing-config';
import {
  PUBLICATION_BUILD_PROFILE_V4,
  type PublicationPlanSelection,
} from '@daoyuan/publication/domain/build-plan';
import { publicStoreIdentityForEnvironment } from '@daoyuan/publication/domain/shared';
import {
  resolveWorkshopR2RuntimeConfig,
} from '@daoyuan/blob/workshop/server/r2-runtime-config';

import { assertWorkshopPublicationSigningKeyIsolation } from './runtime-key-isolation';

type WorkshopResolvedPublicationRuntimeComponents = Readonly<{
  blob: ReturnType<typeof resolveWorkshopR2RuntimeConfig>;
  signing: WorkshopDymodSigningConfiguration;
  planSelection: PublicationPlanSelection;
}>;

/**
 * Publication's deployment is the one its R2 configuration names; the signing
 * keys are checked against the same deployment's trust domain as they are read.
 */
export function resolveWorkshopPublicationRuntimeComponents(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopResolvedPublicationRuntimeComponents {
  const blob = resolveWorkshopR2RuntimeConfig(environment);
  const signing = readWorkshopDymodSigningConfiguration(environment);
  assertWorkshopPublicationSigningKeyIsolation(signing.signingKeys, environment);

  return Object.freeze({
    blob,
    signing,
    planSelection: Object.freeze({
      environment: blob.environment,
      trustDomain: blob.environment,
      activeKeyId: signing.signingKeys.activeKeyId,
      publicStoreIdentity: publicStoreIdentityForEnvironment(blob.environment),
      publicOrigin: blob.publicOrigin,
      buildProfile: PUBLICATION_BUILD_PROFILE_V4,
    }),
  });
}

let planSelection: PublicationPlanSelection | undefined;

export function getWorkshopPublicationPlanSelection():
PublicationPlanSelection {
  planSelection ??= resolveWorkshopPublicationRuntimeComponents().planSelection;
  return planSelection;
}
