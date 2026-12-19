import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { sha256Schema } from '@daoyuan/domain/mod-content/primitives';
import {
  DYMOD_MAX_MANIFEST_BYTES,
  dymodArtifactByteLengthSchema,
} from '@daoyuan/domain/dymod/build-profile';
import {
  dymodManifestSchemaV1,
  dymodManifestSchemaV2,
  dymodManifestWireSchema,
  dymodManifestWireSchemaV1V3,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  dymodTrustDomainSchema,
} from '@daoyuan/domain/dymod/key-registry';
import {
  publicationBuildPlanEnvelopeSchemaV1,
  publicationBuildPlanWireSchema,
  publicationBuildPlanWireSchemaV1V2,
  publicationBuildPlanWireSchemaV1V3,
  publicationBuildPlanWireSchemaV1V4,
  publicationImagePathnameVersion,
} from './build-plan';
import { releasePublicationIdSchema } from './release-publication';
import {
  PUBLICATION_MAX_ASSET_OBJECTS,
  publicationBuildIdSchema,
  publicationObjectIdSchema,
} from './shared';

const PublicationBuildSchemaVersion = 6 as const;

const publicationSignedManifestSchemaV1 = z.strictObject({
  manifest: dymodManifestSchemaV1,
  sha256: sha256Schema,
  byteLength: z.number().int().positive().max(DYMOD_MAX_MANIFEST_BYTES).safe(),
  signature: z.strictObject({
    algorithm: dymodSignatureAlgorithmSchema,
    keyId: dymodKeyIdSchema,
    trustDomain: dymodTrustDomainSchema,
  }),
});

/** Builds v2/v3 froze Manifest v1/v2; Manifest v3 first appears in Build v4. */
const publicationSignedManifestSchemaV2 = publicationSignedManifestSchemaV1.extend({
  manifest: z.union([dymodManifestSchemaV1, dymodManifestSchemaV2]),
});
const publicationSignedManifestSchemaV4 = publicationSignedManifestSchemaV1.extend({ manifest: dymodManifestWireSchemaV1V3 });
/** Manifest v4, whose images are package-keyed, first appears in Build v5. */
const publicationSignedManifestSchemaV5 = publicationSignedManifestSchemaV1.extend({ manifest: dymodManifestWireSchema });

export const publicationArtifactIdentitySchemaV1 = z.strictObject({
  sha256: sha256Schema,
  byteLength: dymodArtifactByteLengthSchema,
});

const publicationBuildDataSchemaV1Base = z.object({
  buildId: publicationBuildIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  buildPlan: publicationBuildPlanEnvelopeSchemaV1,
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
});
const publicationBuildDataSchemaV2Base = z.object({ ...publicationBuildDataSchemaV1Base.shape, signedManifest: publicationSignedManifestSchemaV2 });
const publicationBuildDataSchemaV3Base = publicationBuildDataSchemaV2Base.extend({
  buildPlan: publicationBuildPlanWireSchemaV1V2,
});
const publicationBuildDataSchemaV4Base = publicationBuildDataSchemaV3Base.extend({
  buildPlan: publicationBuildPlanWireSchemaV1V3,
  signedManifest: publicationSignedManifestSchemaV4,
});
/** Build v5 records Plan v4 and Manifest v4; every other field keeps its v4 meaning. */
const publicationBuildDataSchemaV5Base = publicationBuildDataSchemaV4Base.extend({
  buildPlan: publicationBuildPlanWireSchemaV1V4,
  signedManifest: publicationSignedManifestSchemaV5,
});
/** Build v6 records Plan v5, which may name its CardManifests by stored hash. */
const publicationBuildDataSchemaV6Base = publicationBuildDataSchemaV5Base.extend({
  buildPlan: publicationBuildPlanWireSchema,
});
function refinePublicationBuildDataSchemaV1(build: z.infer<typeof publicationBuildDataSchemaV1Base> | z.infer<typeof publicationBuildDataSchemaV2Base> | z.infer<typeof publicationBuildDataSchemaV3Base> | z.infer<typeof publicationBuildDataSchemaV4Base> | z.infer<typeof publicationBuildDataSchemaV5Base> | z.infer<typeof publicationBuildDataSchemaV6Base>, context: z.RefinementCtx): void {
  const plan = build.buildPlan.data;
  const lineage = plan.sourceLineage;
  if (build.releasePublicationId !== lineage.releasePublicationId) {
    context.addIssue({
      code: 'custom',
      path: ['releasePublicationId'],
      message: 'Publication build must preserve its configured plan identity',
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
  // Only a plan that publishes package-keyed images may sign Manifest v4.
  if (
    build.signedManifest.manifest.schemaVersion >= 4
    && publicationImagePathnameVersion(plan.buildProfile) !== 2
  ) {
    context.addIssue({
      code: 'custom',
      path: ['signedManifest', 'manifest', 'schemaVersion'],
      message: 'Signed manifest version must follow the frozen content compiler profile',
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
}
const publicationBuildDataSchemaV1 = publicationBuildDataSchemaV1Base.superRefine(refinePublicationBuildDataSchemaV1);
const publicationBuildDataSchemaV2 = publicationBuildDataSchemaV2Base.superRefine(refinePublicationBuildDataSchemaV1);

export const publicationBuildEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  publicationBuildDataSchemaV1,
);

export const publicationBuildEnvelopeSchemaV2 = createEnvelopeSchema(2, publicationBuildDataSchemaV2);

const publicationBuildDataSchemaV3 = publicationBuildDataSchemaV3Base.superRefine(refinePublicationBuildDataSchemaV1);
const publicationBuildEnvelopeSchemaV3 = createEnvelopeSchema(3, publicationBuildDataSchemaV3);
/** Shipped Build versions frozen inside PackageRelease v3. */
export const publicationBuildWireSchemaV1V3 = z.discriminatedUnion('schemaVersion', [
  publicationBuildEnvelopeSchemaV1, publicationBuildEnvelopeSchemaV2, publicationBuildEnvelopeSchemaV3,
]);
const publicationBuildDataSchemaV4 = publicationBuildDataSchemaV4Base.superRefine(refinePublicationBuildDataSchemaV1);
const publicationBuildEnvelopeSchemaV4 = createEnvelopeSchema(4, publicationBuildDataSchemaV4);
/** Shipped Build versions frozen inside PackageRelease v5. */
export const publicationBuildWireSchemaV1V4 = z.discriminatedUnion('schemaVersion', [
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationBuildEnvelopeSchemaV3,
  publicationBuildEnvelopeSchemaV4,
]);
const publicationBuildDataSchemaV5 = publicationBuildDataSchemaV5Base.superRefine(refinePublicationBuildDataSchemaV1);
const publicationBuildEnvelopeSchemaV5 = createEnvelopeSchema(5, publicationBuildDataSchemaV5);
/** Shipped Build versions frozen inside PackageRelease v6. */
export const publicationBuildWireSchemaV1V5 = z.discriminatedUnion('schemaVersion', [
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationBuildEnvelopeSchemaV3,
  publicationBuildEnvelopeSchemaV4,
  publicationBuildEnvelopeSchemaV5,
]);
export const publicationBuildDataSchemaV6 = publicationBuildDataSchemaV6Base.superRefine(refinePublicationBuildDataSchemaV1);
const publicationBuildEnvelopeSchemaV6 = createEnvelopeSchema(6, publicationBuildDataSchemaV6);
export const publicationBuildWireSchema = z.discriminatedUnion('schemaVersion', [
  publicationBuildEnvelopeSchemaV1,
  publicationBuildEnvelopeSchemaV2,
  publicationBuildEnvelopeSchemaV3,
  publicationBuildEnvelopeSchemaV4,
  publicationBuildEnvelopeSchemaV5,
  publicationBuildEnvelopeSchemaV6,
]);
export type PublicationBuildData = z.infer<typeof publicationBuildDataSchemaV6>;

export const publicationBuildCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationBuildSchemaVersion,
  dataSchema: publicationBuildDataSchemaV6,
  persistedSchema: publicationBuildWireSchema,
  migrate: (persisted) => persisted.data,
});
export type PublicationArtifactIdentityV1 = z.infer<
  typeof publicationArtifactIdentitySchemaV1
>;
