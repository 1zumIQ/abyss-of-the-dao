import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  dymodArchiveBuildProfileSchemaV1,
  dymodContentCompilerProfileSchemaV1,
  dymodTrustDomainSchema,
} from '@/modules/dymod/domain';
import {
  trustedCatalogSnapshotPersistedEnvelopeSchema,
} from '@/modules/resolution/domain';

import {
  releasePublicationInputDataSchemaV1,
} from './release-publication-input';
import {
  packageReleaseIdSchema,
  publicationEnvironmentSchema,
  publicationPublicOriginSchema,
  publicationPublicStoreIdentitySchema,
  publicStoreIdentityForEnvironment,
} from './shared';

/** V1 is the M10 lineage-only envelope; executable publication begins at V2. */
export const PublicationBuildPlanSchemaVersion = 2 as const;
export const FrozenPublicationPlanSchemaVersion = PublicationBuildPlanSchemaVersion;

export const publicationBuildProfileSchemaV1 = z.strictObject({
  contentCompiler: dymodContentCompilerProfileSchemaV1,
  archive: dymodArchiveBuildProfileSchemaV1,
});

export const PUBLICATION_BUILD_PROFILE_V1 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
  archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
});

export const publicationSourceLineageSchemaV2 = z.strictObject({
  ...releasePublicationInputDataSchemaV1.shape,
  baseReleaseId: z.uuidv7().nullable(),
});

/**
 * Complete immutable configuration selected in the approval transaction.
 * Every retry uses this exact plan; runtime configuration may only resolve the
 * named resources and must never replace them with whatever is active later.
 */
export const frozenPublicationPlanDataSchemaV2 = z.object({
  configuration: z.literal('configured'),
  plannedReleaseId: packageReleaseIdSchema,
  sourceLineage: publicationSourceLineageSchemaV2,
  environment: publicationEnvironmentSchema,
  trustDomain: dymodTrustDomainSchema,
  keyId: dymodKeyIdSchema,
  buildProfile: publicationBuildProfileSchemaV1,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  approvalCatalog: trustedCatalogSnapshotPersistedEnvelopeSchema,
  approvalCatalogHash: sha256Schema,
  frozenAt: z.iso.datetime({ offset: true }),
}).superRefine((plan, context) => {
  if (plan.environment !== plan.trustDomain) {
    context.addIssue({
      code: 'custom',
      path: ['trustDomain'],
      message: 'Publication trust domain must match its isolated deployment environment',
    });
  }
  if (plan.publicStoreIdentity !== publicStoreIdentityForEnvironment(plan.environment)) {
    context.addIssue({
      code: 'custom',
      path: ['publicStoreIdentity'],
      message: 'Publication public Store must match its isolated deployment environment',
    });
  }
});

export const publicationBuildPlanReadDataSchemaV2 =
  frozenPublicationPlanDataSchemaV2;

export const publicationBuildPlanEnvelopeSchemaV2 = createEnvelopeSchema(
  PublicationBuildPlanSchemaVersion,
  frozenPublicationPlanDataSchemaV2,
);

export const publicationBuildPlanPersistedSchema =
  publicationBuildPlanEnvelopeSchemaV2;

export const publicationBuildPlanReadCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildPlanSchemaVersion,
  dataSchema: publicationBuildPlanReadDataSchemaV2,
  persistedSchema: publicationBuildPlanPersistedSchema,
  migrate: (persisted) => persisted.data,
});

const publicationBuildPlanWriterCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildPlanSchemaVersion,
  dataSchema: frozenPublicationPlanDataSchemaV2,
  persistedSchema: publicationBuildPlanEnvelopeSchemaV2,
  migrate: (persisted) => persisted.data,
});

/**
 * The rebuilt database only contains configured V2 plans. Unknown or historical
 * database rows fail closed instead of retaining a lineage-only reader.
 */
export const publicationBuildPlanCodec = Object.freeze({
  ...publicationBuildPlanReadCodec,
  currentSchema: publicationBuildPlanWriterCodec.currentSchema,
  encode: publicationBuildPlanWriterCodec.encode,
  encodeJson: publicationBuildPlanWriterCodec.encodeJson,
});

export function requireExecutablePublicationBuildPlan(
  plan: PublicationBuildPlanReadDataV2,
): FrozenPublicationPlanV2 {
  return frozenPublicationPlanDataSchemaV2.parse(plan);
}

export type PublicationBuildProfileV1 = z.infer<
  typeof publicationBuildProfileSchemaV1
>;
export type PublicationSourceLineageV2 = z.infer<
  typeof publicationSourceLineageSchemaV2
>;
export type FrozenPublicationPlanV2 = z.infer<
  typeof frozenPublicationPlanDataSchemaV2
>;
export type PublicationBuildPlanReadDataV2 = z.infer<
  typeof publicationBuildPlanReadDataSchemaV2
>;
