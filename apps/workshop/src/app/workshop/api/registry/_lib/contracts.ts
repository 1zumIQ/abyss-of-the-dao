import 'server-only';

import { z } from 'zod';

import {
  artifactDownloadMetadataSchemaV1,
} from '@/modules/registry/domain';

export const WORKSHOP_REGISTRY_ARTIFACT_RESPONSE_HEADERS = Object.freeze({
  sha256: 'X-Daoyuan-Artifact-SHA256',
  byteLength: 'X-Daoyuan-Artifact-Byte-Length',
} as const);

export const workshopRegistryArtifactResponseMetadataSchemaV1 = z.strictObject({
  sha256: artifactDownloadMetadataSchemaV1.shape.sha256,
  byteLength: artifactDownloadMetadataSchemaV1.shape.byteLength,
});
