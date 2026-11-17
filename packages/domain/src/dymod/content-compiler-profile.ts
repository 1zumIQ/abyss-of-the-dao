import { z } from 'zod';

const DymodContentCompilerProfileSchemaVersion = 1 as const;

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

/** Projection that adds opening presets to Manifest v2. */
const dymodContentCompilerProfileSchemaV2 = z.strictObject({
  schemaVersion: z.literal(2),
  profile: z.literal('workshop-dymod-content-v2'),
});
/** Shipped profiles frozen by Publication BuildPlan v2. */
export const dymodContentCompilerProfileSchemaV1V2 = z.discriminatedUnion('schemaVersion', [
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV2,
]);
export const DYMOD_CONTENT_COMPILER_PROFILE_V2 = Object.freeze(
  dymodContentCompilerProfileSchemaV2.parse({ schemaVersion: 2, profile: 'workshop-dymod-content-v2' }),
);

export type DymodContentCompilerProfileV2 = z.infer<typeof dymodContentCompilerProfileSchemaV2>;

/** Projection that adds Tavern Helper script entries to Manifest v3. */
const dymodContentCompilerProfileSchemaV3 = z.strictObject({
  schemaVersion: z.literal(3),
  profile: z.literal('workshop-dymod-content-v3'),
});
/** Shipped profiles frozen by Publication BuildPlan v3. */
export const dymodContentCompilerProfileSchemaV1V3 = z.discriminatedUnion('schemaVersion', [
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV2,
  dymodContentCompilerProfileSchemaV3,
]);
export const DYMOD_CONTENT_COMPILER_PROFILE_V3 = Object.freeze(
  dymodContentCompilerProfileSchemaV3.parse({ schemaVersion: 3, profile: 'workshop-dymod-content-v3' }),
);

export type DymodContentCompilerProfileV3 = z.infer<typeof dymodContentCompilerProfileSchemaV3>;

/**
 * Current projection names every published image by its package-shared V2
 * pathname, in Manifest v4. Earlier profiles name it by its release (V1).
 */
const dymodContentCompilerProfileSchemaV4 = z.strictObject({
  schemaVersion: z.literal(4),
  profile: z.literal('workshop-dymod-content-v4'),
});
export const dymodContentCompilerProfileSchema = z.discriminatedUnion('schemaVersion', [
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV2,
  dymodContentCompilerProfileSchemaV3,
  dymodContentCompilerProfileSchemaV4,
]);
export type DymodContentCompilerProfile = z.infer<typeof dymodContentCompilerProfileSchema>;
export const DYMOD_CONTENT_COMPILER_PROFILE_V4 = Object.freeze(
  dymodContentCompilerProfileSchemaV4.parse({ schemaVersion: 4, profile: 'workshop-dymod-content-v4' }),
);

export type DymodContentCompilerProfileV4 = z.infer<typeof dymodContentCompilerProfileSchemaV4>;

/** The published image pathname layout a frozen profile's output references. */
export function dymodPublishedImagePathnameVersion(
  profile: Pick<DymodContentCompilerProfile, 'schemaVersion'>,
): 1 | 2 {
  return profile.schemaVersion >= 4 ? 2 : 1;
}
