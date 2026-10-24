declare const __DAOYUAN_CHARACTER_CREATOR_BUILD_ID__: string | undefined;
declare const __DAOYUAN_WORKSHOP_ORIGIN__: string | undefined;

export type CharacterCreatorBuildIdentity = Readonly<{
  buildId: string;
  workshopOrigin: string;
}>;

/**
 * The creator is delivered inside Regex JSON rather than a CDN release, so the
 * build tool stamps a content hash of the shipped Regex artifact. A copied report can
 * then be matched to the exact artifact. Source and test runs have no build.
 */
export function characterCreatorBuildIdentity(): CharacterCreatorBuildIdentity {
  return {
    buildId: typeof __DAOYUAN_CHARACTER_CREATOR_BUILD_ID__ === 'string'
      ? __DAOYUAN_CHARACTER_CREATOR_BUILD_ID__ : 'unavailable',
    workshopOrigin: typeof __DAOYUAN_WORKSHOP_ORIGIN__ === 'string'
      ? __DAOYUAN_WORKSHOP_ORIGIN__ : 'unavailable',
  };
}
