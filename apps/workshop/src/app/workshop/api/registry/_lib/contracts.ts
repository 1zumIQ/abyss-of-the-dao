import 'server-only';

import { z } from 'zod';

import {
  artifactDownloadMetadataSchemaV1,
  artifactDownloadResponseDataSchemaV1,
  registryArtifactDownloadApiPath,
} from '@/modules/registry/domain';

export const WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS = Object.freeze({
  sha256: 'X-Daoyuan-Artifact-SHA256',
  byteLength: 'X-Daoyuan-Artifact-Byte-Length',
} as const);

export const workshopRegistryArtifactResponseMetadataSchemaV1 = z.strictObject({
  sha256: artifactDownloadMetadataSchemaV1.shape.sha256,
  byteLength: artifactDownloadMetadataSchemaV1.shape.byteLength,
});

const immutableArtifactLocationSchema = z.url()
  .startsWith('https://')
  .max(2_048)
  .superRefine((value, context) => {
    try {
      const parsed = new URL(value);
      if (
        parsed.protocol !== 'https:'
        || parsed.username.length > 0
        || parsed.password.length > 0
        || parsed.hash.length > 0
        || !parsed.pathname.endsWith('/artifact.dymod')
        || parsed.toString() !== value
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Artifact redirect location must be a canonical immutable HTTPS URL',
        });
      }
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Artifact redirect location must be a canonical immutable HTTPS URL',
      });
    }
  });

export const workshopRegistryArtifactRedirectSchemaV1 = z.object({
  ...artifactDownloadResponseDataSchemaV1.shape,
  location: immutableArtifactLocationSchema,
}).superRefine((value, context) => {
  const expectedDownloadUrl = registryArtifactDownloadApiPath(
    value.packageId,
    value.version,
  );
  if (value.artifact.downloadUrl !== expectedDownloadUrl) {
    context.addIssue({
      code: 'custom',
      path: ['artifact', 'downloadUrl'],
      message: 'Artifact metadata must reference its canonical Registry endpoint',
    });
  }
});

/**
 * The HTTP redirect only needs authenticated artifact identity and a target.
 * Legacy Neon projections may carry signing and provider metadata, while the
 * materialized Registry deliberately does not; neither belongs in the 307.
 */
export const workshopRegistryArtifactHttpRedirectSchemaV1 = z.strictObject({
  packageId: artifactDownloadResponseDataSchemaV1.shape.packageId,
  version: artifactDownloadResponseDataSchemaV1.shape.version,
  artifact: workshopRegistryArtifactResponseMetadataSchemaV1,
  location: immutableArtifactLocationSchema,
});

export type WorkshopRegistryArtifactRedirectV1 = z.infer<
  typeof workshopRegistryArtifactRedirectSchemaV1
>;

export type WorkshopRegistryArtifactRedirectInputV1 = z.input<
  typeof workshopRegistryArtifactRedirectSchemaV1
>;

export type WorkshopRegistryArtifactHttpRedirectV1 = z.infer<
  typeof workshopRegistryArtifactHttpRedirectSchemaV1
>;
