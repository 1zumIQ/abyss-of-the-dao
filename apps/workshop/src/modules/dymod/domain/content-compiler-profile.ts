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

/** Current projection adds opening presets to Manifest v2. */
export const dymodContentCompilerProfileSchemaV2 = z.strictObject({
  schemaVersion: z.literal(2),
  profile: z.literal('workshop-dymod-content-v2'),
});
export const dymodContentCompilerProfileSchema = z.discriminatedUnion('schemaVersion', [
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV2,
]);
export type DymodContentCompilerProfile = z.infer<typeof dymodContentCompilerProfileSchema>;
export const DYMOD_CONTENT_COMPILER_PROFILE_V2 = Object.freeze(
  dymodContentCompilerProfileSchemaV2.parse({ schemaVersion: 2, profile: 'workshop-dymod-content-v2' }),
);

export type DymodContentCompilerProfileV2 = z.infer<typeof dymodContentCompilerProfileSchemaV2>;
