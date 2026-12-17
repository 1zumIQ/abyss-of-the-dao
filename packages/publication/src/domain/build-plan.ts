import {
  createVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { dymodKeyIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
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
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
  dymodContentCompilerProfileSchema,
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV1V2,
  dymodContentCompilerProfileSchemaV1V3,
  dymodPublishedImagePathnameVersion,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import {
  dymodTrustDomainSchema,
} from '@daoyuan/domain/dymod/key-registry';
import {
  trustedCatalogSnapshotEnvelopeSchema,
  trustedCatalogSnapshotEnvelopeSchemaV1,
} from '@daoyuan/domain/resolution/contracts';
import {
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';

import {
  releasePublicationInputDataSchemaV1,
} from './release-publication-input';
import {
  publicationEnvironmentSchema,
  publicationPublicOriginSchema,
  publicationPublicStoreIdentitySchema,
  publicStoreIdentityForEnvironment,
  type PublicationImagePathnameVersion,
} from './shared';

const PublicationBuildPlanSchemaVersion = 4 as const;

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
 * decodable.
 */
const publicationBuildProfileSchemaV3 = publicationBuildProfileSchemaV1.extend({
  contentCompiler: dymodContentCompilerProfileSchemaV1V3,
  archive: dymodArchiveBuildProfileSchema,
});
export const PUBLICATION_BUILD_PROFILE_V3 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V3,
  archive: DYMOD_ARCHIVE_WRITER_PROFILE,
});

/**
 * Plan v4 can freeze content compiler profile v4, which publishes each image
 * at its package-shared pathname. A migrated plan keeps its frozen profile, so
 * a publication approved under an earlier profile still publishes
 * release-keyed images; new approvals freeze profile v4.
 */
const publicationBuildProfileSchemaV4 = publicationBuildProfileSchemaV1.extend({
  contentCompiler: dymodContentCompilerProfileSchema,
  archive: dymodArchiveBuildProfileSchema,
});
export const PUBLICATION_BUILD_PROFILE_V4 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V4,
  archive: DYMOD_ARCHIVE_WRITER_PROFILE,
});

/** The image pathname layout a frozen build profile publishes and signs. */
export function publicationImagePathnameVersion(
  buildProfile: Readonly<{ contentCompiler: Readonly<{ schemaVersion: 1 | 2 | 3 | 4 }> }>,
): PublicationImagePathnameVersion {
  return dymodPublishedImagePathnameVersion(buildProfile.contentCompiler);
}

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
function refinePlan(
  plan: Readonly<Pick<
    z.infer<typeof frozenPublicationPlanBase>,
    'environment' | 'trustDomain' | 'publicStoreIdentity'
  >>,
  context: z.RefinementCtx,
): void {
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
/**
 * Plan v4 freezes compiler profile v4. Migrated v1–v3 plans keep their exact
 * frozen profile, so the normalized plan admits every shipped profile.
 */
const frozenPublicationPlanV4Base = frozenPublicationPlanV3Base.extend({
  buildProfile: publicationBuildProfileSchemaV4,
});
export const frozenPublicationPlanDataSchemaV1 = frozenPublicationPlanBase.superRefine(refinePlan);
const frozenPublicationPlanDataSchemaV2 = frozenPublicationPlanV2Base.superRefine(refinePlan);
const frozenPublicationPlanDataSchemaV3 = frozenPublicationPlanV3Base.superRefine(refinePlan);
export const frozenPublicationPlanDataSchemaV4 = frozenPublicationPlanV4Base.superRefine(refinePlan);

export const publicationBuildPlanEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  frozenPublicationPlanDataSchemaV1,
);

const publicationBuildPlanEnvelopeSchemaV2 = createEnvelopeSchema(2, frozenPublicationPlanDataSchemaV2);
/** Shipped plan versions frozen inside PublicationBuild v3. */
export const publicationBuildPlanWireSchemaV1V2 = z.discriminatedUnion('schemaVersion', [
  publicationBuildPlanEnvelopeSchemaV1, publicationBuildPlanEnvelopeSchemaV2,
]);
const publicationBuildPlanEnvelopeSchemaV3 = createEnvelopeSchema(3, frozenPublicationPlanDataSchemaV3);
/** Shipped plan versions frozen inside PublicationBuild v4. */
export const publicationBuildPlanWireSchemaV1V3 = z.discriminatedUnion('schemaVersion', [
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildPlanEnvelopeSchemaV2,
  publicationBuildPlanEnvelopeSchemaV3,
]);
const publicationBuildPlanEnvelopeSchemaV4 = createEnvelopeSchema(4, frozenPublicationPlanDataSchemaV4);
export const publicationBuildPlanWireSchema = z.discriminatedUnion('schemaVersion', [
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildPlanEnvelopeSchemaV2,
  publicationBuildPlanEnvelopeSchemaV3,
  publicationBuildPlanEnvelopeSchemaV4,
]);
const withoutApprovalCatalog = { approvalCatalog: true } as const;
/**
 * Plan v1–v4 without `approvalCatalog`, for a reader that needs one published
 * image's lineage, public origin and frozen profile. Each branch keeps its
 * version's field schemas, profile admission and environment refinement. It
 * cannot verify the plan or catalog hash, which cover the catalog bytes; every
 * other plan reader keeps that verified identity.
 */
export const publicationBuildPlanWithoutCatalogWireSchema = z.discriminatedUnion('schemaVersion', [
  // `.omit` throws on a refined object, so each branch omits from its base.
  createEnvelopeSchema(1, frozenPublicationPlanBase.omit(withoutApprovalCatalog).superRefine(refinePlan)),
  createEnvelopeSchema(2, frozenPublicationPlanV2Base.omit(withoutApprovalCatalog).superRefine(refinePlan)),
  createEnvelopeSchema(3, frozenPublicationPlanV3Base.omit(withoutApprovalCatalog).superRefine(refinePlan)),
  createEnvelopeSchema(4, frozenPublicationPlanV4Base.omit(withoutApprovalCatalog).superRefine(refinePlan)),
]);
export const publicationBuildPlanCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildPlanSchemaVersion,
  dataSchema: frozenPublicationPlanDataSchemaV4,
  persistedSchema: publicationBuildPlanWireSchema,
  migrate: (persisted) => persisted.data,
});
export type FrozenPublicationPlan = z.infer<typeof frozenPublicationPlanDataSchemaV4>;
/** The public configuration selected at approval, before the active signing key is frozen. */
export type PublicationPlanSelection = Readonly<Pick<FrozenPublicationPlan,
  'environment' | 'trustDomain' | 'publicStoreIdentity' | 'publicOrigin' | 'buildProfile'
> & { activeKeyId: FrozenPublicationPlan['keyId'] }>;

export type PublicationBuildProfile = z.infer<typeof publicationBuildProfileSchemaV4>;
export type PublicationSourceLineageV1 = z.infer<
  typeof publicationSourceLineageSchemaV1
>;
export type FrozenPublicationPlanV1 = z.infer<
  typeof frozenPublicationPlanDataSchemaV1
>;
