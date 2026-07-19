import { describe, expect, it } from '@jest/globals';

import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  dymodContentCompilerProfileSchemaV1,
} from './content-compiler-profile';

describe('dymod content compiler profile', () => {
  it('pins the complete V1 parser and serializer implementation', () => {
    expect(dymodContentCompilerProfileSchemaV1.parse(
      DYMOD_CONTENT_COMPILER_PROFILE_V1,
    )).toEqual(DYMOD_CONTENT_COMPILER_PROFILE_V1);
    expect(Object.isFrozen(DYMOD_CONTENT_COMPILER_PROFILE_V1)).toBe(true);
  });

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
});
