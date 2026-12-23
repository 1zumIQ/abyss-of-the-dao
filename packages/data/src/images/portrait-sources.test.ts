import { describe, expect, it } from 'vitest';

import {
  applySourceImageOverrides,
  appendSourceImageHistory,
  sourceImagesFromIndex,
  decodeLegacySourcePortraits,
  decodeImagesJson,
  discoverSourceImages,
  flattenSourceImageDomains,
  flattenSourceImages,
  parsePortraitUrlArray,
  resolveSourceImageCharacterNames,
  resolveSourceImageLoreTitles,
  sourcePortraitsToImages,
} from './portrait-sources';

describe('images.json decoding', () => {
  const index = {
    schemaVersion: 2,
    data: {
      entities: {
        林若悠: {
          type: 'character',
          images: [{
            url: 'https://example.com/one.png',
            theme: 'nai',
            tags: ['WIKI-2026-W34'],
            comment: 'Nai',
          }],
        },
        玉灵宫: {
          type: 'sect',
          images: [{ url: 'https://example.com/map.png', theme: 'map', tags: [] }],
        },
      },
    },
  } as const;

  it('validates the complete index and projects character metadata without sect UI data', () => {
    const decoded = decodeImagesJson(index);
    expect(Object.keys(decoded.data.entities)).toEqual(['林若悠', '玉灵宫']);
    expect(sourceImagesFromIndex(decoded).character).toEqual({
      林若悠: [{
        url: 'https://example.com/one.png',
        theme: 'nai',
        tags: ['WIKI-2026-W34'],
        comment: 'Nai',
      }],
    });
  });

  it('fails atomically for invalid or future documents', () => {
    expect(() => decodeImagesJson({ ...index, schemaVersion: 3 })).toThrow();
    expect(() => decodeImagesJson({
      ...index,
      data: { entities: { 林若悠: { type: 'character', images: [] } } },
    })).toThrow();
  });

  it('preserves character and sect discovery as separate ownership domains', () => {
    expect(discoverSourceImages({
      imageDiscovery: 'images-json',
      source: {},
      sourceLabel: 'source.json',
      imagesJson: index,
      imagesLabel: 'images.json',
    })).toEqual({
      character: {
        林若悠: [{
          url: 'https://example.com/one.png',
          theme: 'nai',
          tags: ['WIKI-2026-W34'],
          comment: 'Nai',
        }],
      },
      sect: {
        玉灵宫: [{
          url: 'https://example.com/map.png',
          theme: 'map',
          tags: [],
        }],
      },
    });
  });

  it('fails closed when a sect name is not a unique exact Lore title', () => {
    expect(() => resolveSourceImageLoreTitles(
      { 玉灵宫: [{ url: 'https://example.com/map.png', theme: 'map', tags: [] }] },
      [
        { title: '玉灵宫' },
        { title: '玉灵宫' },
      ],
      'v53 sect source images',
    ))
      .toThrow(/sect.*玉灵宫.*(ambiguous|unique|duplicate)/iu);
  });
});

describe('legacy source adaptation', () => {
  it('rejects a computed portrait key instead of evaluating it while reading the card', () => {
    const source = { data: { extensions: { regex_scripts: [{
      scriptName: 'MVU状态栏',
      replaceString: 'const charPortraits = { ["Name"]: "https://example.com/image.png" };',
    }] } } };
    expect(() => decodeLegacySourcePortraits(source)).toThrow(/literal/u);
  });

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

    const portraits = decodeLegacySourcePortraits(source);
    expect(portraits).toEqual({
      default: { 姬昊天: ['https://example.com/ji.png'] },
      female: { 构军: ['https://example.com/female.png'] },
      special: {},
    });
    expect(sourcePortraitsToImages(portraits)).toEqual({
      姬昊天: [{ url: 'https://example.com/ji.png', theme: 'default', tags: [] }],
      构军: [{ url: 'https://example.com/female.png', theme: 'female', tags: [] }],
    });
  });
});

describe('source image authoring', () => {
  it('replaces or deletes complete ordered lists and preserves usage indices', () => {
    const images = {
      林若悠: [{ url: 'https://example.com/old.png', theme: 'default', tags: [] }],
      乔梦玉: [{ url: 'https://example.com/remove.png', theme: 'default', tags: [] }],
    };
    const next = applySourceImageOverrides(images, {
      default: {
        林若悠: [
          'https://example.com/new-1.png',
          'https://example.com/new-2.png',
        ],
        乔梦玉: null,
      },
    });

    expect(next).toEqual({
      林若悠: [
        { url: 'https://example.com/new-1.png', theme: 'default', tags: [] },
        { url: 'https://example.com/new-2.png', theme: 'default', tags: [] },
      ],
    });
    expect(flattenSourceImages('v53', next).map(({ index }) => index))
      .toEqual([0, 1]);
  });

  it('appends history after current images and removes duplicate URLs', () => {
    const images = {
      林若悠: [{ url: 'https://example.com/current.png', theme: 'default', tags: [] }],
    };

    expect(appendSourceImageHistory(images, {
      default: {
        林若悠: [
          'https://example.com/current.png',
          'https://example.com/history.png',
        ],
      },
    }).林若悠).toEqual([
      { url: 'https://example.com/current.png', theme: 'default', tags: [] },
      { url: 'https://example.com/history.png', theme: 'default', tags: [] },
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

describe('theme-aware source images', () => {
  it('keeps special own-property character names through decoding and name resolution', () => {
    const entity = {
      type: 'character',
      images: [{ url: 'https://example.com/special-name.png', theme: 'default', tags: [] }],
    } as const;
    const input = JSON.parse(JSON.stringify({
      schemaVersion: 2,
      data: {
        entities: Object.fromEntries([
          ['__proto__', entity],
          ['constructor', entity],
          ['toString', entity],
        ]),
      },
    })) as unknown;

    const projected = sourceImagesFromIndex(decodeImagesJson(input)).character;
    const resolved = resolveSourceImageCharacterNames(projected, [
      { name: '__proto__', aliases: [] },
      { name: 'constructor', aliases: [] },
      { name: 'toString', aliases: [] },
    ]);

    expect(Object.keys(resolved)).toEqual(['__proto__', 'constructor', 'toString']);
    expect(Object.hasOwn(resolved, '__proto__')).toBe(true);
    expect(resolved.__proto__?.[0]?.url).toBe('https://example.com/special-name.png');
  });

  it('preserves open metadata while known manual buckets replace only their theme', () => {
    const images = applySourceImageOverrides({
      林若悠: [
        { url: 'https://example.com/default.png', theme: 'default', tags: [] },
        { url: 'https://example.com/nai.png', theme: 'nai', tags: ['weekly'], comment: 'Nai' },
      ],
    }, { default: { 林若悠: ['https://example.com/override.png'] } });
    const withHistory = appendSourceImageHistory(images, {
      special: { 林若悠: ['https://example.com/special.png'] },
    });

    expect(withHistory.林若悠).toEqual([
      { url: 'https://example.com/override.png', theme: 'default', tags: [] },
      { url: 'https://example.com/nai.png', theme: 'nai', tags: ['weekly'], comment: 'Nai' },
      { url: 'https://example.com/special.png', theme: 'special', tags: [] },
    ]);
    expect(flattenSourceImages('v53', withHistory).map(({ index }) => index))
      .toEqual([0, 1, 2]);
  });

  it('does not restore an old theme when upstream reclassifies a historical URL', () => {
    const images = appendSourceImageHistory({
      玖柒: [{
        url: 'https://example.com/reclassified.png',
        theme: 'wedding',
        tags: ['upstream'],
      }],
    }, {
      default: { 玖柒: ['https://example.com/reclassified.png'] },
    });

    expect(images.玖柒).toEqual([{
      url: 'https://example.com/reclassified.png',
      theme: 'wedding',
      tags: ['upstream'],
    }]);
  });

  it('merges canonical and alias entities without losing distinct metadata', () => {
    expect(resolveSourceImageCharacterNames({
      青衣: [{ url: 'https://example.com/shared.png', theme: 'default', tags: [] }],
      绛鳞王: [
        { url: 'https://example.com/shared.png', theme: 'default', tags: [] },
        { url: 'https://example.com/shared.png', theme: 'special', tags: [] },
      ],
    }, [{ name: '青衣', aliases: ['绛鳞王'] }])).toEqual({
      青衣: [
        { url: 'https://example.com/shared.png', theme: 'default', tags: [] },
        { url: 'https://example.com/shared.png', theme: 'special', tags: [] },
      ],
    });
  });
});

describe('source image character name resolution', () => {
  it('keeps canonical images first and merges alias-only images once', () => {
    const images = {
      绛鳞王: [
        { url: 'https://example.com/shared.png', theme: 'default', tags: [] },
        { url: 'https://example.com/alias-only.png', theme: 'default', tags: [] },
      ],
      青衣: [{ url: 'https://example.com/shared.png', theme: 'default', tags: [] }],
    };

    expect(resolveSourceImageCharacterNames(images, [{
      name: '青衣',
      aliases: ['绛鳞王'],
    }])).toEqual({
      青衣: [
        { url: 'https://example.com/shared.png', theme: 'default', tags: [] },
        { url: 'https://example.com/alias-only.png', theme: 'default', tags: [] },
      ],
    });
  });

  it('fails closed for unknown and ambiguous image names', () => {
    const images = {
      别名: [{ url: 'https://example.com/image.png', theme: 'default', tags: [] }],
    };

    expect(() => resolveSourceImageCharacterNames(images, []))
      .toThrow('unknown character');
    expect(() => resolveSourceImageCharacterNames(images, [
      { name: '角色一', aliases: ['别名'] },
      { name: '角色二', aliases: ['别名'] },
    ])).toThrow('ambiguous');
  });

  it('fails closed when a character and a sect own the same image usage', () => {
    const images = { 玉灵宫: [{ url: 'https://example.com/shared.png', theme: 'default', tags: [] }] };
    expect(() => flattenSourceImageDomains('v53', { character: images, sect: images })).toThrow('owner collision');
  });
});
