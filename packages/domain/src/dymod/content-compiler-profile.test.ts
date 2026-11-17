import { describe, expect, it } from 'vitest';

import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V2,
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
  dymodContentCompilerProfileSchema,
  dymodContentCompilerProfileSchemaV1,
  dymodContentCompilerProfileSchemaV1V3,
  dymodPublishedImagePathnameVersion,
} from './content-compiler-profile';

describe('dymod content compiler profile', () => {
  it('fails closed on future, altered, or additive profiles', () => {
    expect(dymodContentCompilerProfileSchemaV1.safeParse({
      ...DYMOD_CONTENT_COMPILER_PROFILE_V1,
      schemaVersion: 2,
    }).success).toBe(false);
    expect(dymodContentCompilerProfileSchemaV1.safeParse({
      ...DYMOD_CONTENT_COMPILER_PROFILE_V1,
      profile: 'workshop-dymod-content-v2',
    }).success).toBe(false);
    expect(dymodContentCompilerProfileSchemaV1.safeParse({
      ...DYMOD_CONTENT_COMPILER_PROFILE_V1,
      serializer: 'deployment-default',
    }).success).toBe(false);
  });

  it('keeps the shipped profile union frozen and admits v4 only in the current one', () => {
    expect(DYMOD_CONTENT_COMPILER_PROFILE_V4).toEqual({ schemaVersion: 4, profile: 'workshop-dymod-content-v4' });
    for (const profile of [DYMOD_CONTENT_COMPILER_PROFILE_V1, DYMOD_CONTENT_COMPILER_PROFILE_V2, DYMOD_CONTENT_COMPILER_PROFILE_V3]) {
      expect(dymodContentCompilerProfileSchemaV1V3.parse(profile)).toEqual(profile);
      expect(dymodContentCompilerProfileSchema.parse(profile)).toEqual(profile);
    }
    expect(dymodContentCompilerProfileSchemaV1V3.safeParse(DYMOD_CONTENT_COMPILER_PROFILE_V4).success).toBe(false);
    expect(dymodContentCompilerProfileSchema.parse(DYMOD_CONTENT_COMPILER_PROFILE_V4)).toEqual(DYMOD_CONTENT_COMPILER_PROFILE_V4);
    expect(dymodContentCompilerProfileSchema.safeParse({ ...DYMOD_CONTENT_COMPILER_PROFILE_V4, profile: 'workshop-dymod-content-v3' }).success).toBe(false);
    expect(dymodContentCompilerProfileSchema.safeParse({ ...DYMOD_CONTENT_COMPILER_PROFILE_V3, profile: 'workshop-dymod-content-v4' }).success).toBe(false);
  });

  it('names release-keyed images for shipped profiles and package-shared images from v4', () => {
    expect(dymodPublishedImagePathnameVersion(DYMOD_CONTENT_COMPILER_PROFILE_V1)).toBe(1);
    expect(dymodPublishedImagePathnameVersion(DYMOD_CONTENT_COMPILER_PROFILE_V2)).toBe(1);
    expect(dymodPublishedImagePathnameVersion(DYMOD_CONTENT_COMPILER_PROFILE_V3)).toBe(1);
    expect(dymodPublishedImagePathnameVersion(DYMOD_CONTENT_COMPILER_PROFILE_V4)).toBe(2);
  });
});
