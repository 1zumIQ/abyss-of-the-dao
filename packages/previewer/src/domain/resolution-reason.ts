import { z } from 'zod';

import { packageVersionSchema, semverRangeSchema } from '@daoyuan/domain/mod-content/manifest';
import { resolutionNodeIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';

export const LocalPreviewResolutionReasonSchemaVersion = 1 as const;
export const LOCAL_PREVIEW_RESOLUTION_REASON_LIMIT_V1 = 4_096;

const versionsSchemaV1 = z.array(packageVersionSchema).max(256);

export const localPreviewResolutionReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('presence'),
    nodeId: resolutionNodeIdSchemaV1,
    requirement: z.enum(['presence', 'hard-pin']),
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('dependency'),
    sourceNodeId: resolutionNodeIdSchemaV1,
    sourceVersions: versionsSchemaV1,
    targetNodeId: resolutionNodeIdSchemaV1,
    ranges: z.array(semverRangeSchema).max(256),
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('conflict'),
    sourceNodeId: resolutionNodeIdSchemaV1,
    sourceVersion: packageVersionSchema,
    targetNodeId: resolutionNodeIdSchemaV1,
    range: semverRangeSchema,
    targetVersions: versionsSchemaV1,
  }),
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('no-versions'),
    nodeId: resolutionNodeIdSchemaV1,
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('dependency-cycle'),
    nodeIds: z.array(resolutionNodeIdSchemaV1).min(1).max(10_128),
  }),
  // A historical release that conflicts with card components is never a
  // candidate. Named when its package took part in a failed solve.
  z.strictObject({
    schemaVersion: z.literal(LocalPreviewResolutionReasonSchemaVersion),
    kind: z.literal('release-ineligible'),
    nodeId: resolutionNodeIdSchemaV1,
    version: packageVersionSchema,
    componentIds: z.array(z.string().min(1).max(160)).min(1).max(256),
  }),
]);

export type LocalPreviewResolutionReasonV1 = z.infer<
  typeof localPreviewResolutionReasonSchemaV1
>;
