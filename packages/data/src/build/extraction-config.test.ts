import { describe, expect, it } from 'vitest';
import { unregisteredVersions } from '../versions/testing/staged-definitions';
import {
  classifyEntry,
  deriveLoreTitleFromConfig,
  loreCategoryFromBucket,
  loadExtractionConfig,
  resolveExtractionConfig,
  type CompiledExtractionConfig,
} from './extraction-config';

const baseRaw = {
  $schema: 2,
  $all: {
    categories: {
      character: { label: '人物' },
      excluded: { label: '系统指令' },
      lore: ['境界体系', '势力', '种族'],
    },
    classification: [
      { bucket: 'character', match: { any: ['(苏千媚)'] } },
      {
        bucket: 'character',
        match: {
          any: ['(人物详情)'],
          none: ['(地点|势力|物品)'],
        },
      },
      { bucket: 'lore:境界体系', match: { any: ['^境界$'] } },
      { bucket: 'lore:势力', match: { any: ['^势力详情[:：]'] } },
      { bucket: 'lore:种族', match: { any: ['^妖族$'] } },
    ],
    titleDerivation: {
      lore: ['^势力详情[:：]\\s*', '^详细[:：]\\s*'],
    },
    characterExtraction: {},
    imageDiscovery: 'legacy',
  },
};

function makeConfig(overrides: Record<string, unknown> = {}): CompiledExtractionConfig {
  return resolveExtractionConfig({ ...baseRaw, ...overrides } as unknown, 'v51', 'test-config');
}

describe('resolveExtractionConfig', () => {
  it.each([
    ['回忆', 'lore:叙事机制'],
    ['合理性审查', 'lore:其它底层机制'],
    ['天道战斗审查', 'lore:其它底层机制'],
    ['玄天界动态人物相遇', 'lore:其它底层机制'],
    ['仙界动态人物相遇', 'lore:其它底层机制'],
  ])('keeps the catalog category and title for plot-only %s', (title, bucket) => {
    const config = loadExtractionConfig('v55');
    expect(classifyEntry(`[mvu_plot]${title}`, config)).toBe(bucket);
    expect(deriveLoreTitleFromConfig(`[mvu_plot]${title}`, config)).toBe(title);
  });

  it('compiles $all into a valid config', () => {
    const config = makeConfig();
    expect(config.categories.lore).toEqual(['境界体系', '势力', '种族']);
    expect(config.categories.character).toBe(true);
    expect(config.categories.excluded).toBe(true);
    expect(config.classification).toHaveLength(5);
    expect(config.titleDerivation.lore).toHaveLength(2);
    expect(config.characterExtraction).toEqual({});
  });

  it('compiles regex patterns into RegExp instances', () => {
    const config = makeConfig();
    expect(config.classification[0].match.any[0]).toBeInstanceOf(RegExp);
    expect(config.titleDerivation.lore[0]).toBeInstanceOf(RegExp);
  });

  it('rejects unknown lore category in categories', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, categories: { ...baseRaw.$all.categories, lore: ['未知类别'] } } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('unknown lore category: 未知类别');
  });

  it('rejects unknown lore category in classification bucket', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, classification: [...baseRaw.$all.classification, { bucket: 'lore:未知', match: { any: ['x'] } }] } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('unknown lore category: 未知');
  });

  it('rejects invalid bucket name', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, classification: [{ bucket: 'invalid', match: { any: ['x'] } }] } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('invalid bucket: invalid');
  });

  it('rejects invalid regex pattern', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, classification: [{ bucket: 'character', match: { any: ['[invalid'] } }] } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('invalid regex');
  });

  it('rejects duplicate lore categories', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, categories: { ...baseRaw.$all.categories, lore: ['境界体系', '境界体系'] } } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('duplicate lore category: 境界体系');
  });

  it('rejects wrong $schema', () => {
    expect(() => resolveExtractionConfig({ $schema: 1, $all: {} } as unknown, 'v51', 'test')).toThrow('$schema must be 2');
  });

  it('rejects missing $all', () => {
    expect(() => resolveExtractionConfig({ $schema: 2 } as unknown, 'v51', 'test')).toThrow('$all must be an object');
  });

  it('rejects "latest" version bucket', () => {
    expect(() => resolveExtractionConfig({ $schema: 2, $all: {}, latest: {} } as unknown, 'v51', 'test')).toThrow('latest is not supported');
  });

  it('rejects an unregistered version bucket', () => {
    const { series } = unregisteredVersions();
    expect(() => resolveExtractionConfig({ $schema: 2, $all: {}, [series.key]: {} }, 'v51', 'test')).toThrow('not a valid version bucket');
  });

  it('rejects rule missing both any and none', () => {
    expect(() =>
      resolveExtractionConfig(
        { ...baseRaw, $all: { ...baseRaw.$all, classification: [{ bucket: 'character', match: {} }] } } as unknown,
        'v51',
        'test',
      ),
    ).toThrow('at least one of "any" or "none"');
  });

  it('merges version override into $all (arrays replace, objects merge)', () => {
    const config = resolveExtractionConfig(
      {
        ...baseRaw,
        v51: {
          classification: [{ bucket: 'lore:种族', match: { any: ['^新种族$'] } }],
        },
      } as unknown,
      'v51',
      'test',
    );
    expect(config.classification).toHaveLength(1);
    expect(config.classification[0].bucket).toBe('lore:种族');
    expect(config.categories.lore).toEqual(['境界体系', '势力', '种族']);
  });

  it('falls back to $all when no version override', () => {
    const config = resolveExtractionConfig(baseRaw as unknown, 'v49', 'test');
    expect(config.classification).toHaveLength(5);
  });
});

describe('classifyEntry', () => {
  const config = makeConfig();

  it('returns "character" for special character entries (first-match-wins)', () => {
    expect(classifyEntry('苏千媚', config)).toBe('character');
  });

  it('returns "character" for include && !exclude entries', () => {
    expect(classifyEntry('人物详情：林若悠', config)).toBe('character');
  });

  it('returns "excluded" when include matches but exclude also matches', () => {
    expect(classifyEntry('人物详情：势力相关', config)).toBe('excluded');
  });

  it('returns lore bucket for lore entries', () => {
    expect(classifyEntry('境界', config)).toBe('lore:境界体系');
    expect(classifyEntry('势力详情：广寒宫', config)).toBe('lore:势力');
    expect(classifyEntry('妖族', config)).toBe('lore:种族');
  });

  it('returns "excluded" for unmatched entries (engine directives)', () => {
    expect(classifyEntry('状态栏', config)).toBe('excluded');
    expect(classifyEntry('变量列表', config)).toBe('excluded');
  });

  it('returns "excluded" for empty comment', () => {
    expect(classifyEntry('', config)).toBe('excluded');
    expect(classifyEntry('   ', config)).toBe('excluded');
  });

  it('normalizes whitespace before matching', () => {
    expect(classifyEntry('  苏千媚  ', config)).toBe('character');
    expect(classifyEntry('  境界  ', config)).toBe('lore:境界体系');
  });

  it('respects rule order (first match wins)', () => {
    const orderedConfig = resolveExtractionConfig(
      {
        $schema: 2,
        $all: {
          categories: { character: true, excluded: true, lore: ['种族'] },
          classification: [
            { bucket: 'lore:种族', match: { any: ['苏千媚'] } },
            { bucket: 'character', match: { any: ['苏千媚'] } },
          ],
          titleDerivation: { lore: [] },
          characterExtraction: {},
          imageDiscovery: 'legacy',
        },
      } as unknown,
      'v51',
      'test',
    );
    expect(classifyEntry('苏千媚', orderedConfig)).toBe('lore:种族');
  });
});

describe('loreCategoryFromBucket', () => {
  it('extracts category from lore bucket', () => {
    expect(loreCategoryFromBucket('lore:境界体系')).toBe('境界体系');
    expect(loreCategoryFromBucket('lore:势力')).toBe('势力');
  });

  it('returns null for non-lore buckets', () => {
    expect(loreCategoryFromBucket('character')).toBeNull();
    expect(loreCategoryFromBucket('excluded')).toBeNull();
  });
});

describe('deriveLoreTitleFromConfig', () => {
  const config = makeConfig();

  it('strips configured prefixes in order', () => {
    expect(deriveLoreTitleFromConfig('势力详情：广寒宫', config)).toBe('广寒宫');
  });

  it('keeps plain titles unchanged', () => {
    expect(deriveLoreTitleFromConfig('境界', config)).toBe('境界');
  });

  it('falls back to normalized comment when all prefixes stripped to empty', () => {
    const config2 = resolveExtractionConfig(
      {
        $schema: 2,
        $all: {
          categories: { character: true, excluded: true, lore: ['势力'] },
          classification: [],
          titleDerivation: { lore: ['^.+$'] },
          characterExtraction: {},
          imageDiscovery: 'legacy',
        },
      } as unknown,
      'v51',
      'test',
    );
    expect(deriveLoreTitleFromConfig('势力详情', config2)).toBe('势力详情');
  });
});
