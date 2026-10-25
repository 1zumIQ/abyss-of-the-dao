import {
  bootstrapCharacterCreator as bootstrapConfiguredCharacterCreator,
  configureCharacterCreatorBuildIdentity,
  mountCharacterCreator,
} from '@daoyuan/character-creator/app';

declare const __DAOYUAN_CHARACTER_CREATOR_BUILD_ID__: string;
declare const __DAOYUAN_WORKSHOP_ORIGIN__: string;

configureCharacterCreatorBuildIdentity({
  buildId: __DAOYUAN_CHARACTER_CREATOR_BUILD_ID__,
  workshopOrigin: __DAOYUAN_WORKSHOP_ORIGIN__,
});

/** The shipped Regex calls `DaoYuanCharacterCreator.bootstrapCharacterCreator(window)`. */
export function bootstrapCharacterCreator(frameWindow: Window = window) {
  return bootstrapConfiguredCharacterCreator(frameWindow, { workshopOrigin: __DAOYUAN_WORKSHOP_ORIGIN__ });
}

export { mountCharacterCreator };
