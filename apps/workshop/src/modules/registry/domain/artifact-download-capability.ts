import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  packageVersionSchema,
} from '@daoyuan/domain/mod-content';
import { packageIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';

import { registryArtifactIdentitySchemaV1 } from './snapshot-common';

const ArtifactDownloadCapabilitySchemaVersion = 1 as const;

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

export const artifactDownloadCapabilityResponseCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: ArtifactDownloadCapabilitySchemaVersion,
    dataSchema: artifactDownloadCapabilityResponseDataSchemaV1,
  });
export const artifactDownloadCapabilityResponseEnvelopeSchemaV1 = artifactDownloadCapabilityResponseCodec.currentSchema;

export type ArtifactDownloadCapabilityResponseDataV1 = z.infer<
  typeof artifactDownloadCapabilityResponseDataSchemaV1
>;
