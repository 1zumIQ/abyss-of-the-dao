import { z } from 'zod';

export const DymodContentCompilerProfileSchemaVersion = 1 as const;

/**
 * Identifies the complete deterministic content projection implemented by the
 * V1 remark/GFM and PostCSS pipelines. Parser, serializer, resource-rewrite,
 * Unicode, and canonical JSON behavior are all part of this immutable profile;
 * changing any of them requires a new profile and an explicit compiler branch.
 */
export const dymodContentCompilerProfileSchemaV1 = z.strictObject({
  schemaVersion: z.literal(DymodContentCompilerProfileSchemaVersion),
  profile: z.literal('workshop-dymod-content-v1'),
});

export type DymodContentCompilerProfileV1 = z.infer<
  typeof dymodContentCompilerProfileSchemaV1
>;

export const DYMOD_CONTENT_COMPILER_PROFILE_V1: DymodContentCompilerProfileV1 = Object.freeze({
  schemaVersion: DymodContentCompilerProfileSchemaVersion,
  profile: 'workshop-dymod-content-v1',
});
