import { describe, expect, it } from 'vitest';

import { GENDERS, type CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { PortraitVariant } from '@daoyuan/content/character/domain';
import { resolvePortraitRouteState } from './portrait-route-state';

function image(theme: string, url: string) {
  return {
    url,
    theme,
    tags: [],
    width: 800,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: { url: `${url}.jpg`, width: 400, height: 600 },
  };
}

/** Each optional portrait is absent, present with a URL, or present with a blank URL. */
const PORTRAIT_STATES = ['absent', 'present', 'blank'] as const;
type PortraitState = typeof PORTRAIT_STATES[number];

function character(gender: CharacterRecord['gender'], female: PortraitState, special: PortraitState): CharacterRecord {
  const optional = ([['female', female], ['special', special]] as const).flatMap(([theme, state]) => (
    state === 'absent' ? [] : [image(theme, state === 'blank' ? '  ' : `${theme}.webp`)]
  ));
  return {
    id: 1,
    name: '甲',
    aliases: [],
    enabled: true,
    sourceComment: '甲',
    affiliation: '散修',
    gender,
    world: '玄天界',
    realm: '炼气期',
    realmTier: '炼气期',
    rawText: '甲',
    images: [image('default', 'default.webp'), ...optional],
  };
}

/** Independent statement of which variants a character's page can show. */
function shows(gender: CharacterRecord['gender'], female: PortraitState, special: PortraitState, variant: PortraitVariant): boolean {
  if (variant === 'female') return gender === '男' && female === 'present';
  if (variant === 'special') return special === 'present';
  return true;
}

const URL_PORTRAITS = [undefined, 'male', 'female', 'special', ' Female ', 'SPECIAL', 'bogus', ''] as const;
const FALLBACKS = [undefined, 'male', 'female', 'special'] as const;
const OPTIONAL_BOOLEANS = [undefined, true, false] as const;
const BOOLEANS = [true, false] as const;

describe('portrait route state', () => {
  it('for every character, URL, fallback and hydration state, names only variants the character can show', () => {
    let cases = 0;
    for (const gender of GENDERS) {
      for (const female of PORTRAIT_STATES) {
        for (const special of PORTRAIT_STATES) {
          const record = character(gender, female, special);
          const canShow = (variant: PortraitVariant) => shows(gender, female, special, variant);
          const hasAlternate = canShow('female') || canShow('special');
          for (const currentUrlPortrait of URL_PORTRAITS) {
            for (const fallbackPortrait of FALLBACKS) {
              for (const fallbackShouldShare of OPTIONAL_BOOLEANS) {
                for (const isPortraitHydrated of BOOLEANS) {
                  for (const waitForPreferenceHydration of BOOLEANS) {
                    const state = resolvePortraitRouteState({
                      character: record,
                      currentUrlPortrait,
                      fallbackPortrait,
                      fallbackShouldShare,
                      isPortraitHydrated,
                      waitForPreferenceHydration,
                    });
                    cases += 1;
                    expect(canShow(state.activeVariant)).toBe(true);
                    if (state.explicitVariant !== undefined) expect(canShow(state.explicitVariant)).toBe(true);
                    if (state.normalizedUrlPortrait !== undefined) expect(canShow(state.normalizedUrlPortrait)).toBe(true);
                    expect(state.currentUrlPortrait).toBe(currentUrlPortrait);
                    if (state.needsPortraitPreferenceHydration) expect(state.activeVariant).toBe('male');
                    if (!hasAlternate && gender !== '男') {
                      expect(state.explicitVariant).toBeUndefined();
                      expect(state.normalizedUrlPortrait).toBeUndefined();
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(GENDERS.length * 9 * URL_PORTRAITS.length * FALLBACKS.length * 3 * 2 * 2);
  });
});
