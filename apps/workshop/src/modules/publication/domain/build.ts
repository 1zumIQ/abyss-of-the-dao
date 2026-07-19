import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
  sha256Schema,
} from '@/modules/content/domain';
import {
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_MANIFEST_BYTES,
  dymodManifestSchemaV1,
  dymodTrustDomainSchema,
} from '@/modules/dymod/domain';
import { releasePublicationIdSchema } from '@/modules/review/domain';

import { publicationBuildPlanEnvelopeSchemaV2 } from './build-plan';
import {
  PUBLICATION_MAX_ASSET_OBJECTS,
  publicationAttemptIdSchema,
  publicationBuildIdSchema,
  publicationObjectIdSchema,
} from './shared';

export const PublicationBuildSchemaVersion = 1 as const;

export const publicationSignedManifestSchemaV1 = z.strictObject({
  manifest: dymodManifestSchemaV1,
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_MANIFEST_BYTES).safe(),
  signature: z.strictObject({
    algorithm: dymodSignatureAlgorithmSchema,
    keyId: dymodKeyIdSchema,
    trustDomain: dymodTrustDomainSchema,
  }),
});

export const publicationArtifactIdentitySchemaV1 = z.strictObject({
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_ARTIFACT_BYTES).safe(),
});

export const publicationBuildDataSchemaV1 = z.strictObject({
  buildId: publicationBuildIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
  generation: z.number().int().positive().safe(),
  buildPlan: publicationBuildPlanEnvelopeSchemaV2,
  buildPlanHash: sha256Schema,
  buildProfileHash: sha256Schema,
  objectInventoryHash: sha256Schema,
  artifactObjectId: publicationObjectIdSchema,
  assetObjectIds: z.array(publicationObjectIdSchema)
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .refine(
      (objectIds) => new Set(objectIds).size === objectIds.length,
      'Publication build asset object IDs must be unique',
    )
    .refine(
      (objectIds) => objectIds.every((objectId, index) => (
        index === 0 || objectIds[index - 1] < objectId
      )),
      'Publication build asset object IDs must use canonical order',
    ),
  signedManifest: publicationSignedManifestSchemaV1,
  artifact: publicationArtifactIdentitySchemaV1,
  verification: z.literal('hostile_reader_verified'),
  builtAt: z.iso.datetime({ offset: true }),
}).superRefine((build, context) => {
  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  if (build.releasePublicationId !== lineage.releasePublicationId) {
    context.addIssue({
      code: 'custom',
      path: ['releasePublicationId'],
      message: 'Publication build must preserve its configured V2 plan identity',
    });
  }
  if (
    build.signedManifest.signature.algorithm
      !== build.signedManifest.manifest.signature.algorithm
    || build.signedManifest.signature.keyId !== build.signedManifest.manifest.signature.keyId
    || build.signedManifest.signature.keyId !== plan.keyId
    || build.signedManifest.signature.trustDomain !== plan.trustDomain
  ) {
    context.addIssue({
      code: 'custom',
      path: ['signedManifest', 'signature'],
      message: 'Signed manifest metadata must use the frozen key and trust domain',
    });
  }
  if (
    build.signedManifest.manifest.payload.package.id !== lineage.packageId
    || build.signedManifest.manifest.payload.package.version !== lineage.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['signedManifest', 'manifest', 'payload', 'package'],
      message: 'Signed manifest package identity must match the frozen publication lineage',
    });
  }
  if (build.assetObjectIds.includes(build.artifactObjectId)) {
    context.addIssue({
      code: 'custom',
      path: ['artifactObjectId'],
      message: 'Artifact and asset object identities must be distinct',
    });
  }
  if (Date.parse(build.builtAt) < Date.parse(plan.frozenAt)) {
    context.addIssue({
      code: 'custom',
      path: ['builtAt'],
      message: 'Publication build cannot predate its frozen plan',
    });
  }
});

export const publicationBuildEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationBuildSchemaVersion,
  publicationBuildDataSchemaV1,
).strict();

export const publicationBuildCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildSchemaVersion,
  dataSchema: publicationBuildDataSchemaV1,
  persistedSchema: publicationBuildEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type PublicationSignedManifestV1 = z.infer<
  typeof publicationSignedManifestSchemaV1
>;
export type PublicationArtifactIdentityV1 = z.infer<
  typeof publicationArtifactIdentitySchemaV1
>;
export type PublicationBuildDataV1 = z.infer<typeof publicationBuildDataSchemaV1>;
