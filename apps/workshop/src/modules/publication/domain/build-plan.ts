import {
  createVersionedEnvelopeCodec,
  createEnvelopeSchema,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V2,
  dymodContentCompilerProfileSchema,
  dymodArchiveBuildProfileSchemaV1,
  dymodContentCompilerProfileSchemaV1,
  dymodTrustDomainSchema,
} from '@/modules/dymod/domain';
import {
  trustedCatalogSnapshotEnvelopeSchemaV1,
} from '@/modules/resolution/domain/contracts';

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

export const publicationBuildProfileSchemaV2 = publicationBuildProfileSchemaV1.extend({
  contentCompiler: dymodContentCompilerProfileSchema,
});
export const PUBLICATION_BUILD_PROFILE_V2 = Object.freeze({
  contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V2,
  archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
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
function refinePlan(plan: z.infer<typeof frozenPublicationPlanBase> | z.infer<typeof frozenPublicationPlanV2Base>, context: z.RefinementCtx): void {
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
export const frozenPublicationPlanDataSchemaV1 = frozenPublicationPlanBase.superRefine(refinePlan);
export const frozenPublicationPlanDataSchemaV2 = frozenPublicationPlanV2Base.superRefine(refinePlan);

export const publicationBuildPlanEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  frozenPublicationPlanDataSchemaV1,
);

export const publicationBuildPlanEnvelopeSchemaV2 = createEnvelopeSchema(2, frozenPublicationPlanDataSchemaV2);
export const publicationBuildPlanWireSchema = z.union([
  publicationBuildPlanEnvelopeSchemaV1, publicationBuildPlanEnvelopeSchemaV2,
]);
export const publicationBuildPlanCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildPlanSchemaVersion,
  dataSchema: frozenPublicationPlanDataSchemaV2,
  persistedSchema: publicationBuildPlanWireSchema,
  migrate: (persisted) => persisted.data,
});
export type FrozenPublicationPlan = z.infer<typeof frozenPublicationPlanDataSchemaV2>;
export type PublicationBuildProfile = z.infer<typeof publicationBuildProfileSchemaV2>;

export type PublicationBuildProfileV1 = z.infer<
  typeof publicationBuildProfileSchemaV1
>;
export type PublicationSourceLineageV1 = z.infer<
  typeof publicationSourceLineageSchemaV1
>;
export type FrozenPublicationPlanV1 = z.infer<
  typeof frozenPublicationPlanDataSchemaV1
>;
