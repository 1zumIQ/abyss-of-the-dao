import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { dymodKeyIdSchema, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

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

export function registryArtifactDownloadApiPath(
  rawPackageId: string,
  rawVersion: string,
): string {
  return `/workshop/api/registry/packages/${encodeURIComponent(packageIdSchemaV1.parse(rawPackageId))}/releases/${encodeURIComponent(packageVersionSchema.parse(rawVersion))}/artifact`;
}

export const registryArtifactDownloadPathSchemaV1 = z.string()
  .min(1)
  .max(2_048)
  .superRefine((value, context) => {
    let parsed: URL;
    try {
      parsed = new URL(value, 'https://workshop.invalid');
    } catch {
      context.addIssue({ code: 'custom', message: 'Invalid Workshop artifact URL' });
      return;
    }

    const segments = parsed.pathname.split('/');
    if (
      parsed.origin !== 'https://workshop.invalid'
      || parsed.search !== ''
      || parsed.hash !== ''
      || segments.length !== 9
      || segments[1] !== 'workshop'
      || segments[2] !== 'api'
      || segments[3] !== 'registry'
      || segments[4] !== 'packages'
      || segments[6] !== 'releases'
      || segments[8] !== 'artifact'
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Expected the canonical Workshop artifact API route',
      });
      return;
    }

    try {
      const decodedPackageId = decodeURIComponent(segments[5]);
      const decodedVersion = decodeURIComponent(segments[7]);
      if (registryArtifactDownloadApiPath(decodedPackageId, decodedVersion) !== value) {
        context.addIssue({
          code: 'custom',
          message: 'Workshop artifact API route must use canonical segment encoding',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Workshop artifact API route contains an invalid encoded segment',
      });
    }
  });
