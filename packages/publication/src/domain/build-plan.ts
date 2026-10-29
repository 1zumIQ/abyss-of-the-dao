import {
  createVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  sha256Schema,
} from '@daoyuan/domain/mod-content';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_WRITER_PROFILE,
  dymodArchiveBuildProfileSchema,
  dymodArchiveBuildProfileSchemaV1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V2,
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  dymodContentCompilerProfileSchema,
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV1V2,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  dymodTrustDomainSchema,
} from '@daoyuan/domain/dymod/key-registry';
import {
  trustedCatalogSnapshotEnvelopeSchema,
  trustedCatalogSnapshotEnvelopeSchemaV1,
} from '@daoyuan/domain/resolution/contracts';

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

const PublicationBuildPlanSchemaVersion = 3 as const;

const publicationBuildProfileSchemaV1 = z.strictObject({
  contentCompiler: dymodContentCompilerProfileSchemaV1,
  archive: dymodArchiveBuildProfileSchemaV1,
});

export const PUBLICATION_BUILD_PROFILE_V1 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
  archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
});

const publicationBuildProfileSchemaV2 = publicationBuildProfileSchemaV1.extend({
  contentCompiler: dymodContentCompilerProfileSchemaV1V2,
});
export const PUBLICATION_BUILD_PROFILE_V2 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V2,
  archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
});

/**
 * Plan v3 can freeze the script-capable content compiler profile v3 and, with
 * the larger script capacities, archive profile v2. Like the compiler profile
 * it admits every archive profile, so a plan frozen with v1 limits stays
 * decodable; new approvals freeze the archive writer profile.
 */
const publicationBuildProfileSchemaV3 = publicationBuildProfileSchemaV1.extend({
  contentCompiler: dymodContentCompilerProfileSchema,
  archive: dymodArchiveBuildProfileSchema,
});
export const PUBLICATION_BUILD_PROFILE_V3 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V3,
  archive: DYMOD_ARCHIVE_WRITER_PROFILE,
});

export const publicationSourceLineageSchemaV1 = z.strictObject({
  ...releasePublicationInputDataSchemaV1.shape,
  baseReleaseId: z.uuidv7().nullable(),
});

/**
 * Complete immutable configuration selected in the approval transaction.
 * Every retry uses this exact plan; runtime configuration may only resolve the
 * named resources and must never replace them with whatever is active later.
 */
const frozenPublicationPlanBase = z.object({
  configuration: z.literal('configured'),
  plannedReleaseId: packageReleaseIdSchema,
  sourceLineage: publicationSourceLineageSchemaV1,
  environment: publicationEnvironmentSchema,
  trustDomain: dymodTrustDomainSchema,
  keyId: dymodKeyIdSchema,
  buildProfile: publicationBuildProfileSchemaV1,
  publicStoreIdentity: publicationPublicStoreIdentitySchema,
  publicOrigin: publicationPublicOriginSchema,
  approvalCatalog: trustedCatalogSnapshotEnvelopeSchemaV1,
  approvalCatalogHash: sha256Schema,
  frozenAt: z.iso.datetime({ offset: true }),
});
function refinePlan(plan: z.infer<typeof frozenPublicationPlanBase> | z.infer<typeof frozenPublicationPlanV2Base> | z.infer<typeof frozenPublicationPlanV3Base>, context: z.RefinementCtx): void {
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
}
const frozenPublicationPlanV2Base = frozenPublicationPlanBase.extend({
  buildProfile: publicationBuildProfileSchemaV2,
});
/**
 * Plan v3 freezes catalog v2 and compiler profile v3. Migrated v1/v2 plans keep
 * their exact frozen profile and catalog envelope, so the normalized plan
 * admits every shipped value of both.
 */
const frozenPublicationPlanV3Base = frozenPublicationPlanBase.extend({
  buildProfile: publicationBuildProfileSchemaV3,
  approvalCatalog: trustedCatalogSnapshotEnvelopeSchema,
});
export const frozenPublicationPlanDataSchemaV1 = frozenPublicationPlanBase.superRefine(refinePlan);
const frozenPublicationPlanDataSchemaV2 = frozenPublicationPlanV2Base.superRefine(refinePlan);
export const frozenPublicationPlanDataSchemaV3 = frozenPublicationPlanV3Base.superRefine(refinePlan);

export const publicationBuildPlanEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  frozenPublicationPlanDataSchemaV1,
);

const publicationBuildPlanEnvelopeSchemaV2 = createEnvelopeSchema(2, frozenPublicationPlanDataSchemaV2);
/** Shipped plan versions frozen inside PublicationBuild v3. */
export const publicationBuildPlanWireSchemaV1V2 = z.union([
  publicationBuildPlanEnvelopeSchemaV1, publicationBuildPlanEnvelopeSchemaV2,
]);
const publicationBuildPlanEnvelopeSchemaV3 = createEnvelopeSchema(3, frozenPublicationPlanDataSchemaV3);
export const publicationBuildPlanWireSchema = z.union([
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildPlanEnvelopeSchemaV2,
  publicationBuildPlanEnvelopeSchemaV3,
]);
export const publicationBuildPlanCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildPlanSchemaVersion,
  dataSchema: frozenPublicationPlanDataSchemaV3,
  persistedSchema: publicationBuildPlanWireSchema,
  migrate: (persisted) => persisted.data,
});
export type FrozenPublicationPlan = z.infer<typeof frozenPublicationPlanDataSchemaV3>;
export type PublicationBuildProfile = z.infer<typeof publicationBuildProfileSchemaV3>;
export type PublicationSourceLineageV1 = z.infer<
  typeof publicationSourceLineageSchemaV1
>;
export type FrozenPublicationPlanV1 = z.infer<
  typeof frozenPublicationPlanDataSchemaV1
>;
