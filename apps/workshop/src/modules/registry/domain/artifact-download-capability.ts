import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  packageVersionSchema,
} from '@/modules/content/domain';
import { packageIdSchemaV1 } from '@/modules/resolution/domain';

import { registryArtifactIdentitySchemaV1 } from './snapshot-common';

export const ArtifactDownloadCapabilitySchemaVersion = 1 as const;

/** Private R2 objects stay opaque; integrity and logical media type come from the capability. */
export const REGISTRY_PRIVATE_ARTIFACT_STORAGE_MEDIA_TYPE =
  'application/octet-stream' as const;

export const artifactDownloadCapabilityUrlSchemaV1 = z.url()
  .max(4_096)
  .superRefine((value, context) => {
    try {
      const parsed = new URL(value);
      if (
        parsed.protocol !== 'https:'
        || parsed.username !== ''
        || parsed.password !== ''
        || parsed.hash !== ''
        || parsed.toString() !== value
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Artifact capability must be one canonical HTTPS URL',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Artifact capability must be one canonical HTTPS URL',
      });
    }
  });

export const artifactDownloadCapabilityResponseDataSchemaV1 = z.strictObject({
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  artifact: registryArtifactIdentitySchemaV1,
  signingKeyId: dymodKeyIdSchema,
  download: z.strictObject({
    url: artifactDownloadCapabilityUrlSchemaV1,
    validUntil: z.iso.datetime({ offset: true }),
  }),
});

export const artifactDownloadCapabilityResponseEnvelopeSchemaV1 =
  createEnvelopeSchema(
    ArtifactDownloadCapabilitySchemaVersion,
    artifactDownloadCapabilityResponseDataSchemaV1,
  );

export const artifactDownloadCapabilityResponseCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: ArtifactDownloadCapabilitySchemaVersion,
    dataSchema: artifactDownloadCapabilityResponseDataSchemaV1,
    persistedSchema: artifactDownloadCapabilityResponseEnvelopeSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export type ArtifactDownloadCapabilityResponseDataV1 = z.infer<
  typeof artifactDownloadCapabilityResponseDataSchemaV1
>;
