import { describe, expect, it } from 'vitest';

import {
  applySourcePortraitOverrides,
  appendSourcePortraitHistory,
  decodeLegacySourcePortraits,
  decodePortraitsJson,
  flattenSourcePortraits,
  parsePortraitUrlArray,
  resolveSourcePortraitCharacterNames,
} from './portrait-sources';

describe('portraits.json decoding', () => {
  it('splits ASCII and fullwidth pipes into ordered arrays for all three types', () => {
    expect(decodePortraitsJson({
      charPortraits: {
        林若悠: 'https://example.com/one.png|https://example.com/two.png',
      },
      charPortraitsFemale: {
        林若悠: 'https://example.com/female.png',
      },
      specialPortraits: {
        林若悠: 'https://example.com/special-1.png｜https://example.com/special-2.png',
      },
    })).toEqual({
      default: {
        林若悠: ['https://example.com/one.png', 'https://example.com/two.png'],
      },
      female: {
        林若悠: ['https://example.com/female.png'],
      },
      special: {
        林若悠: [
          'https://example.com/special-1.png',
          'https://example.com/special-2.png',
        ],
      },
    });
  });

  it.each([
    ['missing a required record', {
      charPortraits: {},
      charPortraitsFemale: {},
    }],
    ['containing an empty segment', {
      charPortraits: { 林若悠: 'https://example.com/one.png|' },
      charPortraitsFemale: {},
      specialPortraits: {},
    }],
    ['containing a data URL', {
      charPortraits: { 林若悠: 'data:image/png;base64,AAAA' },
      charPortraitsFemale: {},
      specialPortraits: {},
    }],
    ['duplicating a URL within one list', {
      charPortraits: {
        林若悠: 'https://example.com/one.png|https://example.com/one.png',
      },
      charPortraitsFemale: {},
      specialPortraits: {},
    }],
  ])('fails atomically when %s', (_label, value) => {
    expect(() => decodePortraitsJson(value)).toThrow();
  });
});

describe('legacy source adaptation', () => {
  it('emits current arrays and repairs known protocol-relative legacy entries', () => {
    const source = {
      data: {
        extensions: {
          regex_scripts: [{
            scriptName: 'MVU状态栏',
            replaceString: [
              'const charPortraits = {',
              '  "姬昊天:https": "//example.com/ji.png",',
              '};',
              'const charPortraitsFemale = {',
              '  "构军": "https://example.com/female.png",',
              '};',
            ].join('\n'),
          }],
        },
      },
    };

    expect(decodeLegacySourcePortraits(source)).toEqual({
      default: { 姬昊天: ['https://example.com/ji.png'] },
      female: { 构军: ['https://example.com/female.png'] },
      special: {},
    });
  });
});

describe('source portrait overrides', () => {
  it('replaces or deletes complete ordered lists and preserves usage indices', () => {
    const portraits = decodePortraitsJson({
      charPortraits: {
        林若悠: 'https://example.com/old.png',
        乔梦玉: 'https://example.com/remove.png',
      },
      charPortraitsFemale: {},
      specialPortraits: {},
    });
    const next = applySourcePortraitOverrides(portraits, {
      default: {
        林若悠: [
          'https://example.com/new-1.png',
          'https://example.com/new-2.png',
        ],
        乔梦玉: null,
      },
    });

    expect(next.default).toEqual({
      林若悠: [
        'https://example.com/new-1.png',
        'https://example.com/new-2.png',
      ],
    });
    expect(flattenSourcePortraits('v53', next).map(({ index }) => index))
      .toEqual([0, 1]);
  });

  it('appends history after current images and removes duplicate URLs', () => {
    const portraits = decodePortraitsJson({
      charPortraits: {
        林若悠: 'https://example.com/current.png',
      },
      charPortraitsFemale: {},
      specialPortraits: {},
    });

    expect(appendSourcePortraitHistory(portraits, {
      default: {
        林若悠: [
          'https://example.com/current.png',
          'https://example.com/history.png',
        ],
      },
    }).default.林若悠).toEqual([
      'https://example.com/current.png',
      'https://example.com/history.png',
    ]);
  });

  it('rejects scalar, delimited, duplicate, and data URL override values', () => {
    expect(() => parsePortraitUrlArray('https://example.com/one.png', 'override'))
      .toThrow('non-empty array');
    expect(() => parsePortraitUrlArray(
      ['https://example.com/one.png|https://example.com/two.png'],
      'override',
    )).toThrow('one URL');
    expect(() => parsePortraitUrlArray(
      ['https://example.com/one.png', 'https://example.com/one.png'],
      'override',
    )).toThrow('duplicates');
    expect(() => parsePortraitUrlArray(['data:image/png;base64,AAAA'], 'override'))
      .toThrow('absolute HTTP(S)');
  });
});

describe('portrait character name resolution', () => {
  it('keeps canonical images first and merges alias-only images once', () => {
    const portraits = {
      default: {
        绛鳞王: [
          'https://example.com/shared.png',
          'https://example.com/alias-only.png',
        ],
        青衣: ['https://example.com/shared.png'],
      },
      female: {},
      special: {},
    };

    expect(resolveSourcePortraitCharacterNames(portraits, [{
      name: '青衣',
      aliases: ['绛鳞王'],
    }])).toEqual({
      default: {
        青衣: [
          'https://example.com/shared.png',
          'https://example.com/alias-only.png',
        ],
      },
      female: {},
      special: {},
    });
  });

  it('fails closed for unknown and ambiguous portrait names', () => {
    const portraits = {
      default: { 别名: ['https://example.com/image.png'] },
      female: {},
      special: {},
    };

    expect(() => resolveSourcePortraitCharacterNames(portraits, []))
      .toThrow('unknown character');
    expect(() => resolveSourcePortraitCharacterNames(portraits, [
      { name: '角色一', aliases: ['别名'] },
      { name: '角色二', aliases: ['别名'] },
    ])).toThrow('ambiguous');
  });
});
