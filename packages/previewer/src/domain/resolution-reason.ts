import * as z from 'zod';
import { resolverNodeIdSchema } from '@daoyuan/domain/card-manifest/node-ids';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import { REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE } from '@daoyuan/domain/registry/snapshot-limits';
import { localPreviewSolverProfile } from '@daoyuan/previewer/resolver-profile';

const versionsSchemaV1 = z.array(packageVersionSchema).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE);

export const localPreviewResolutionReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('presence'),
    nodeId: resolverNodeIdSchema,
    requirement: z.enum(['presence', 'hard-pin']),
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('dependency'),
    sourceNodeId: resolverNodeIdSchema,
    sourceVersions: versionsSchemaV1,
    targetNodeId: resolverNodeIdSchema,
    ranges: z.array(semverRangeSchema).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('conflict'),
    sourceNodeId: resolverNodeIdSchema,
    sourceVersion: packageVersionSchema,
    targetNodeId: resolverNodeIdSchema,
    range: semverRangeSchema,
    targetVersions: versionsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('no-versions'),
    nodeId: resolverNodeIdSchema,
    allowedVersions: versionsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('dependency-cycle'),
    nodeIds: z.array(resolverNodeIdSchema).min(1).max(localPreviewSolverProfile.maxNodes),
  }),
  // A historical release that conflicts with card components is never a
  // candidate. Named when its package took part in a failed solve.
  z.strictObject({
    kind: z.literal('release-ineligible'),
    nodeId: resolverNodeIdSchema,
    version: packageVersionSchema,
    componentIds: z.array(z.string().min(1).max(160)).min(1).max(256),
  }),
]);

export type LocalPreviewResolutionReasonV1 = z.infer<
  typeof localPreviewResolutionReasonSchemaV1
>;
