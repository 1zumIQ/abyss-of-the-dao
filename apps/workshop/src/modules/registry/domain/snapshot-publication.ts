import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dlcPackageSchemaV1,
  modPackageSchemaV1,
  packageVersionSchema,
  publisherIdSchema,
} from '@/modules/content/domain';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  parseRegistryReleaseLocatorPathnameV1,
  registryArtifactPathnameSchemaV1,
  registryByteLengthSchema,
  registryPublisherSummarySchemaV1,
  registrySha256Schema,
} from './snapshot-common';
import {
  registryAvailablePackageReleaseSchemaV1,
  registryAvailablePackageSchemaV1,
  registryCardManifestSchemaV1,
} from './snapshot-index';

export const RegistrySnapshotPublicationSourceSchemaVersion = 1 as const;

const registrySnapshotIndexIdentitySchemaV1 = z.strictObject({
  sha256: registrySha256Schema,
  byteLength: registryByteLengthSchema.max(REGISTRY_INDEX_MAX_CANONICAL_BYTES),
});

const registryReleasePublishedDlcPackageSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: dlcPackageSchemaV1.shape.id,
  type: z.literal('dlc'),
  publisher: z.null(),
});

const registryReleasePublishedModPackageSchemaV1 = z.strictObject({
  packageRecordId: z.uuidv7(),
  packageId: modPackageSchemaV1.shape.id,
  type: z.literal('mod'),
  publisher: registryPublisherSummarySchemaV1,
}).superRefine((pkg, context) => {
  if (!pkg.packageId.startsWith(`mod:${pkg.publisher.publisherId}.`)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'Frozen MOD publisher must own the public package ID',
    });
  }
});

export const registryReleasePublishedPackageSchemaV1 = z.discriminatedUnion('type', [
  registryReleasePublishedDlcPackageSchemaV1,
  registryReleasePublishedModPackageSchemaV1,
]);

export const registryReleasePublishedMutationSchemaV1 = z.object({
  kind: z.literal('release_published'),
  releasePublicationId: z.uuidv7(),
  plannedReleaseId: z.uuidv7(),
  package: registryReleasePublishedPackageSchemaV1,
  release: registryAvailablePackageReleaseSchemaV1,
}).superRefine((mutation, context) => {
  if (mutation.release.availability !== 'available') {
    context.addIssue({
      code: 'custom',
      path: ['release', 'availability'],
      message: 'A newly published release must be available',
    });
    return;
  }

  const releaseDocument = parseRegistryReleaseLocatorPathnameV1(
    mutation.release.releaseDocument.pathname,
  );
  const artifact = parseRegistryReleaseLocatorPathnameV1(
    mutation.release.artifact.pathname,
  );
  if (
    releaseDocument?.packageRecordId !== mutation.package.packageRecordId
    || artifact?.packageRecordId !== mutation.package.packageRecordId
    || releaseDocument.version !== mutation.release.version
    || artifact.version !== mutation.release.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['release'],
      message: 'Frozen release locators must match its package record and version',
    });
  }
});

const registryPackageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

const registryAvailabilityRevisionSchemaV1 = z.number().int().positive().safe();

export const registryCardManifestsChangedMutationSchemaV1 = z.object({
  kind: z.literal('card_manifests_changed'),
  cardManifests: z.array(registryCardManifestSchemaV1)
    .max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
});

const registryReleaseAvailabilityMutationShapeV1 = {
  packageId: registryPackageIdSchemaV1,
  version: packageVersionSchema,
  releaseId: z.uuidv7(),
  availabilityRevision: registryAvailabilityRevisionSchemaV1,
} as const;

export const registryReleaseYankedMutationSchemaV1 = z.object({
  kind: z.literal('release_yanked'),
  ...registryReleaseAvailabilityMutationShapeV1,
});

export const registryReleaseRestoredMutationSchemaV1 = z.object({
  kind: z.literal('release_restored'),
  ...registryReleaseAvailabilityMutationShapeV1,
  artifactPathname: registryArtifactPathnameSchemaV1,
}).superRefine((mutation, context) => {
  const artifact = parseRegistryReleaseLocatorPathnameV1(mutation.artifactPathname);
  if (artifact?.version !== mutation.version) {
    context.addIssue({
      code: 'custom',
      path: ['artifactPathname'],
      message: 'Restored artifact pathname must match the frozen release version',
    });
  }
});

export const registryPackageWithdrawnMutationSchemaV1 = z.object({
  kind: z.literal('package_withdrawn'),
  packageRecordId: z.uuidv7(),
  packageId: registryPackageIdSchemaV1,
});

export const registryPackageRestoredMutationSchemaV1 = z.object({
  kind: z.literal('package_restored'),
  packageRecordId: z.uuidv7(),
  package: registryAvailablePackageSchemaV1,
}).superRefine((mutation, context) => {
  mutation.package.releases.forEach((release, index) => {
    const document = parseRegistryReleaseLocatorPathnameV1(
      release.releaseDocument.pathname,
    );
    const artifact = release.availability === 'available'
      ? parseRegistryReleaseLocatorPathnameV1(release.artifact.pathname)
      : null;
    if (
      document?.packageRecordId !== mutation.packageRecordId
      || (artifact !== null && artifact.packageRecordId !== mutation.packageRecordId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['package', 'releases', index],
        message: 'Restored package locators must use its frozen package record',
      });
    }
  });
});

export const registryPublisherProfileChangedMutationSchemaV1 = z.object({
  kind: z.literal('publisher_profile_changed'),
  publisherId: publisherIdSchema,
  publisher: registryPublisherSummarySchemaV1,
}).superRefine((mutation, context) => {
  if (mutation.publisher.publisherId !== mutation.publisherId) {
    context.addIssue({
      code: 'custom',
      path: ['publisher', 'publisherId'],
      message: 'Publisher profile projection must match its frozen publisher ID',
    });
  }
});

export const registrySnapshotRenewalMutationSchemaV1 = z.object({
  kind: z.literal('snapshot_renewal'),
  indexIdentity: registrySnapshotIndexIdentitySchemaV1,
});

export const registrySnapshotPublicationSourceDataSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    registryReleasePublishedMutationSchemaV1,
    registryCardManifestsChangedMutationSchemaV1,
    registryReleaseYankedMutationSchemaV1,
    registryReleaseRestoredMutationSchemaV1,
    registryPackageWithdrawnMutationSchemaV1,
    registryPackageRestoredMutationSchemaV1,
    registryPublisherProfileChangedMutationSchemaV1,
    registrySnapshotRenewalMutationSchemaV1,
  ],
);

export const registrySnapshotPublicationSourceEnvelopeSchemaV1 = createEnvelopeSchema(
  RegistrySnapshotPublicationSourceSchemaVersion,
  registrySnapshotPublicationSourceDataSchemaV1,
);

/**
 * Registry publication requests are ordinary persisted Envelopes: same-version
 * additive fields are stripped, while an unknown future version fails closed.
 */
export const registrySnapshotPublicationSourceCodec = createVersionedEnvelopeCodec({
  schemaVersion: RegistrySnapshotPublicationSourceSchemaVersion,
  dataSchema: registrySnapshotPublicationSourceDataSchemaV1,
  persistedSchema: registrySnapshotPublicationSourceEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type RegistrySnapshotIndexIdentityV1 = z.infer<
  typeof registrySnapshotIndexIdentitySchemaV1
>;
export type RegistryReleasePublishedPackageV1 = z.infer<
  typeof registryReleasePublishedPackageSchemaV1
>;
export type RegistryReleasePublishedMutationV1 = z.infer<
  typeof registryReleasePublishedMutationSchemaV1
>;
export type RegistryCardManifestsChangedMutationV1 = z.infer<
  typeof registryCardManifestsChangedMutationSchemaV1
>;
export type RegistryReleaseYankedMutationV1 = z.infer<
  typeof registryReleaseYankedMutationSchemaV1
>;
export type RegistryReleaseRestoredMutationV1 = z.infer<
  typeof registryReleaseRestoredMutationSchemaV1
>;
export type RegistryPackageWithdrawnMutationV1 = z.infer<
  typeof registryPackageWithdrawnMutationSchemaV1
>;
export type RegistryPackageRestoredMutationV1 = z.infer<
  typeof registryPackageRestoredMutationSchemaV1
>;
export type RegistryPublisherProfileChangedMutationV1 = z.infer<
  typeof registryPublisherProfileChangedMutationSchemaV1
>;
export type RegistrySnapshotRenewalMutationV1 = z.infer<
  typeof registrySnapshotRenewalMutationSchemaV1
>;
export type RegistrySnapshotPublicationSourceDataV1 = z.infer<
  typeof registrySnapshotPublicationSourceDataSchemaV1
>;
export type RegistrySnapshotPublicationSourceEnvelopeV1 = z.infer<
  typeof registrySnapshotPublicationSourceEnvelopeSchemaV1
>;
