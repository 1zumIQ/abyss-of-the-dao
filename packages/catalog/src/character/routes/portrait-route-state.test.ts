import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import { afterEach, describe, expect, it } from 'vitest';
import {
  characterPathWithPortrait,
  replacePortraitSearchParam,
  resolvePortraitRouteState,
} from './portrait-route-state';

function portrait(url: string) {
  return {
    url,
    width: 800,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 400,
      height: 600,
    },
  };
}

const han = {
  id: 1,
  name: '韩立',
  aliases: [],
  enabled: true,
  sourceComment: '韩立',
  affiliation: '散修',
  gender: '男',
  world: '玄天界',
  realm: '炼气期',
  realmTier: '炼气期',
  rawText: '韩立',
  portraits: {
    default: [portrait('han-male.webp')],
    female: [portrait('han-female.webp')],
    special: [],
  },
} satisfies CharacterRecord;

const maleWithoutFemale = {
  ...han,
  portraits: {
    ...han.portraits,
    female: [],
  },
} satisfies CharacterRecord;

const hanWithSpecial = {
  ...maleWithoutFemale,
  portraits: {
    ...maleWithoutFemale.portraits,
    special: [portrait('han-special.webp')],
  },
} satisfies CharacterRecord;

const femaleCharacter = {
  ...han,
  name: '林若悠',
  gender: '女',
  portraits: {
    default: [portrait('lin.webp')],
    female: [],
    special: [],
  },
} satisfies CharacterRecord;

const specialCharacter = {
  ...han,
  name: '苏千媚',
  gender: '女',
  portraits: {
    default: [portrait('su-default.webp'), portrait('su-default-2.webp')],
    female: [],
    special: [portrait('su-special.webp')],
  },
} satisfies CharacterRecord;

describe('portraitRouteState', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('prefers explicit female portrait query for switchable characters', () => {
    expect(resolvePortraitRouteState({
      character: han,
      currentUrlPortrait: 'female',
      fallbackPortrait: 'male',
      fallbackShouldShare: false,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'female',
      explicitVariant: 'female',
      currentUrlPortrait: 'female',
      normalizedUrlPortrait: 'female',
    });
  });

  it('uses the hydrated female default as shareable state when no query is present', () => {
    expect(resolvePortraitRouteState({
      character: han,
      currentUrlPortrait: undefined,
      fallbackPortrait: 'female',
      fallbackShouldShare: true,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'female',
      explicitVariant: 'female',
      currentUrlPortrait: undefined,
      normalizedUrlPortrait: undefined,
    });
  });

  it('can wait for portrait preference hydration before showing switchable images', () => {
    expect(resolvePortraitRouteState({
      character: han,
      currentUrlPortrait: undefined,
      fallbackPortrait: 'female',
      fallbackShouldShare: true,
      isPortraitHydrated: false,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      currentUrlPortrait: undefined,
      normalizedUrlPortrait: undefined,
      needsPortraitPreferenceHydration: true,
    });
  });

  it('normalizes unsupported female requests on male characters back to male', () => {
    expect(resolvePortraitRouteState({
      character: maleWithoutFemale,
      currentUrlPortrait: 'female',
      fallbackPortrait: 'male',
      fallbackShouldShare: false,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      explicitVariant: 'male',
      currentUrlPortrait: 'female',
      normalizedUrlPortrait: 'male',
    });
  });

  it('uses supported special portraits and normalizes unsupported requests', () => {
    expect(resolvePortraitRouteState({
      character: hanWithSpecial,
      currentUrlPortrait: 'special',
      fallbackPortrait: 'male',
    })).toEqual({
      activeVariant: 'special',
      explicitVariant: 'special',
      currentUrlPortrait: 'special',
      normalizedUrlPortrait: 'special',
    });

    expect(resolvePortraitRouteState({
      character: maleWithoutFemale,
      currentUrlPortrait: 'special',
      fallbackPortrait: 'male',
    })).toEqual({
      activeVariant: 'male',
      explicitVariant: 'male',
      currentUrlPortrait: 'special',
      normalizedUrlPortrait: 'male',
    });
  });

  it('drops invalid portrait query state for non-switchable female characters', () => {
    expect(resolvePortraitRouteState({
      character: femaleCharacter,
      currentUrlPortrait: 'side',
      fallbackPortrait: 'female',
      fallbackShouldShare: true,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      currentUrlPortrait: 'side',
      normalizedUrlPortrait: undefined,
    });
  });

  it('honors explicit special portrait queries for characters with special portraits', () => {
    expect(resolvePortraitRouteState({
      character: specialCharacter,
      currentUrlPortrait: 'special',
      fallbackPortrait: 'male',
      fallbackShouldShare: false,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'special',
      explicitVariant: 'special',
      currentUrlPortrait: 'special',
      normalizedUrlPortrait: 'special',
    });
  });

  it('drops unsupported variant requests on special-portrait female characters', () => {
    expect(resolvePortraitRouteState({
      character: specialCharacter,
      currentUrlPortrait: 'female',
      fallbackPortrait: 'female',
      fallbackShouldShare: true,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      explicitVariant: undefined,
      currentUrlPortrait: 'female',
      normalizedUrlPortrait: undefined,
    });
  });

  it('ignores the female portrait preference for special-portrait characters', () => {
    expect(resolvePortraitRouteState({
      character: specialCharacter,
      currentUrlPortrait: undefined,
      fallbackPortrait: 'female',
      fallbackShouldShare: true,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      explicitVariant: undefined,
      currentUrlPortrait: undefined,
      normalizedUrlPortrait: undefined,
    });
  });

  it('coerces special requests on female-variant characters back to male', () => {
    expect(resolvePortraitRouteState({
      character: han,
      currentUrlPortrait: 'special',
      fallbackPortrait: 'male',
      fallbackShouldShare: false,
      isPortraitHydrated: true,
      waitForPreferenceHydration: true,
    })).toEqual({
      activeVariant: 'male',
      explicitVariant: 'male',
      currentUrlPortrait: 'special',
      normalizedUrlPortrait: 'male',
    });
  });

  it('builds character paths and replaces portrait search params without losing other URL state', () => {
    expect(characterPathWithPortrait('v52', '韩立', 'female')).toBe('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');
    expect(characterPathWithPortrait('v52', '韩立', 'special')).toBe('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=special');
    expect(characterPathWithPortrait('v52', '韩立', undefined)).toBe('/v52/characters/%E9%9F%A9%E7%AB%8B');

    window.history.replaceState({}, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=side&x=1#bio');

    replacePortraitSearchParam('female');
    expect(window.location.pathname + window.location.search + window.location.hash)
      .toBe('/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&x=1#bio');

    replacePortraitSearchParam(undefined);
    expect(window.location.pathname + window.location.search + window.location.hash)
      .toBe('/v52/characters/%E9%9F%A9%E7%AB%8B?x=1#bio');
  });
});
