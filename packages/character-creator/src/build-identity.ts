export type CharacterCreatorBuildIdentity = Readonly<{
  buildId: string;
  workshopOrigin: string;
}>;

const UNAVAILABLE_BUILD_IDENTITY: CharacterCreatorBuildIdentity = Object.freeze({
  buildId: 'unavailable',
  workshopOrigin: 'unavailable',
});
let buildIdentity = UNAVAILABLE_BUILD_IDENTITY;

/**
 * The creator is delivered inside Regex JSON rather than a CDN release, so the
 * Scripts build stamps a content hash of the shipped Regex artifact and passes
 * it here from its entrypoint. A copied report can then be matched to the exact
 * artifact. Source and test runs have no build.
 */
export function configureCharacterCreatorBuildIdentity(
  identity: Partial<CharacterCreatorBuildIdentity>,
): void {
  buildIdentity = Object.freeze({ ...UNAVAILABLE_BUILD_IDENTITY, ...identity });
}

export function characterCreatorBuildIdentity(): CharacterCreatorBuildIdentity {
  return buildIdentity;
}
