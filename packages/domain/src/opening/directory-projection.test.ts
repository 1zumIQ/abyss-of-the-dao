import { describe, expect, it } from 'vitest';
import { getOpeningAtomicValue, openingDirectorySchemaV1 } from '@daoyuan/domain/opening/directory';
import { buildOpeningDirectory, openingDirectoryReleasesOf, type OpeningDirectoryRelease } from './directory-projection';

const completeId = 'entry_00000000-0000-7000-8000-000000000001';
const partialId = 'entry_00000000-0000-7000-8000-000000000002';
const packageId = 'mod:pub_v1_00000000000000000000000000000000.openings';
/** A thrown ZodError, identified by one issue's path and code (plus any other issue fields given). */
const zodIssue = (path: readonly PropertyKey[], code: string, fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code, ...fields })]) });

function release(): OpeningDirectoryRelease {
  return { packageId, version: '1.0.0', displayName: '青丘合集', openingPresetOrder: [completeId, partialId], openingPresets: {
    [completeId]: { displayName: '林青开局', scope: 'complete', values: { mode: 'simple', protagonist: {
      name: '林青', gender: '女', appearance: '', spiritRoot: '火灵根',
      fortunes: [{ name: '剑骨', description: '剑道通明' }, { name: '福缘', description: '常有机缘' }],
      techniques: [{ name: '归元诀', description: '凝气归元', proficiency: 0 }, { name: '剑诀', description: '御剑' }],
    }, companions: [{ name: '洛璃', realm: '金丹', clothing: '青衣' }, { name: '云舒', gender: '女', race: '狐族', clothing: '' }], opening: { kind: 'fixed', text: '你来到山门前。' } } },
    [partialId]: { displayName: '云裳', scope: 'partial', values: { protagonist: { identity: '散修' }, companion: { clothing: '云纹长衣', abilities: '' } } },
  } };
}

describe('opening publication and author-preview projection', () => {
  it('publishes each parent body once and projects complete plus partial atoms in source order', () => {
    const directory = buildOpeningDirectory([release()]);
    expect(directory.data.sources).toEqual([{ packageId, version: '1.0.0', displayName: '青丘合集' }]);
    expect(directory.data.presets.map((preset) => preset.entryId)).toEqual([completeId, partialId]);
    expect(directory.data.atoms['protagonist.fortunes']).toEqual([{ presetIndex: 0, itemIndex: 0 }, { presetIndex: 0, itemIndex: 1 }]);
    expect(directory.data.atoms['protagonist.techniques']).toHaveLength(2);
    expect(directory.data.atoms.companions).toHaveLength(2);
    expect(directory.data.atoms['companions.realm']).toEqual([{ presetIndex: 0, itemIndex: 0 }]);
    expect(directory.data.atoms['companion.clothing']).toEqual([1]);
    expect(directory.data.atoms['protagonist.appearance']).toBeUndefined();
    expect(directory.data.atoms['companion.abilities']).toBeUndefined();
    expect(getOpeningAtomicValue(directory, 'protagonist', 0)).toEqual({ name: '林青', gender: '女', appearance: '', spiritRoot: '火灵根' });
    expect(getOpeningAtomicValue(directory, 'protagonist.techniques', { presetIndex: 0, itemIndex: 0 })).toEqual({ name: '归元诀', description: '凝气归元', proficiency: 0 });
    expect(getOpeningAtomicValue(directory, 'companions.realm', { presetIndex: 0, itemIndex: 0 })).toBe('金丹');
    expect(JSON.stringify(directory).match(/凝气归元/gu)).toHaveLength(1);
  });
  it('does not create a protagonist profile candidate from fortunes or techniques alone', () => {
    const source = release();
    source.openingPresets = { [partialId]: { displayName: '修行组合', scope: 'partial', values: { protagonist: { fortunes: [{ name: '剑骨', description: '' }] } } } };
    source.openingPresetOrder = [partialId];
    const directory = buildOpeningDirectory([source]);
    expect(directory.data.atoms.protagonist).toBeUndefined();
    expect(directory.data.atoms['protagonist.fortunes']).toEqual([{ presetIndex: 0, itemIndex: 0 }]);
  });
  it('keeps preset order and field lookup for packages of more than 64 presets', () => {
    const presetId = (index: number) => `entry_00000000-0000-7000-8000-${String(index).padStart(12, '0')}`;
    const many = (id: string, count: number): OpeningDirectoryRelease => {
      // Authored order differs from ID order.
      const openingPresetOrder = Array.from({ length: count }, (_, index) => presetId(count - index));
      return { packageId: id, version: '1.0.0', displayName: '合集', openingPresetOrder, openingPresets: Object.fromEntries(
        openingPresetOrder.map((entryId, index) => [entryId, {
          displayName: `预设${index}`, scope: 'partial', values: { protagonist: { identity: `身份${index}` } },
        }]),
      ) };
    };
    const releases = [many('dlc:daoyuan.a', 65), many('dlc:daoyuan.b', 200)];
    const directory = buildOpeningDirectory(releases);
    expect(directory.data.atoms['protagonist.identity']).toHaveLength(265);
    expect(getOpeningAtomicValue(directory, 'protagonist.identity', 65 + 199)).toBe('身份199');
    expect([...openingDirectoryReleasesOf(directory).values()]).toEqual(releases);
  });
  it('normalizes JSON round trips and rejects wrong coordinate kind, unknown field, out-of-bounds, duplicates and missing refs', () => {
    const valid = buildOpeningDirectory([release()]);
    expect(openingDirectorySchemaV1.parse(JSON.parse(JSON.stringify(valid)))).toEqual(valid);
    const mutations: ((data: Record<string, unknown>) => void)[] = [
      (atoms) => { atoms['protagonist.name'] = [{ presetIndex: 0, itemIndex: 0 }]; },
      (atoms) => { atoms['protagonist.fortunes'] = [[0, 0]]; },
      (atoms) => { atoms['companions.realm'] = [{ presetIndex: 0, itemIndex: 8 }]; },
      (atoms) => { atoms['protagonist.name'] = [0, 0]; },
      (atoms) => { atoms['protagonist.name'] = [Number.MAX_SAFE_INTEGER + 1]; },
      (atoms) => { delete atoms['companions.realm']; },
      (atoms) => { atoms['protagonist.typo'] = [0]; },
    ];
    for (const mutate of mutations) {
      const invalid = structuredClone(valid);
      mutate(invalid.data.atoms);
      expect(openingDirectorySchemaV1.safeParse(invalid).success).toBe(false);
    }
    expect(openingDirectorySchemaV1.safeParse({ ...valid, schemaVersion: 2 }).success).toBe(false);
  });
  it('measures a preset body without its directory coordinate against the preset size limit', () => {
    const directory = buildOpeningDirectory([release()]);
    const [preset] = directory.data.presets;
    const { source: _source, ...body } = preset!;
    const withClothing = (bytes: number) => {
      const companions = Array.from({ length: Math.ceil(bytes / 2_000) }, (_, index) => ({
        name: `甲${String(index)}`, clothing: 'x'.repeat(2_000),
      }));
      return { ...directory, data: { ...directory.data, presets: [{ ...body, source: 0, values: { ...body.values, companions } }, directory.data.presets[1]] } };
    };
    const sizeIssue = { path: ['data', 'presets', 0], message: 'Preset content exceeds 256 KiB' };

    expect(openingDirectorySchemaV1.safeParse(withClothing(300 * 1_024)).error?.issues)
      .toContainEqual(expect.objectContaining(sizeIssue));
    expect(openingDirectorySchemaV1.safeParse(withClothing(200 * 1_024)).error?.issues)
      .not.toContainEqual(expect.objectContaining(sizeIssue));
  });
  it('injects trusted source identity, sorts sources deterministically and validates release ordering', () => {
    const first = release();
    const second = { ...release(), packageId: packageId.replace('.openings', '.zeta'), version: '2.0.0' };
    expect(buildOpeningDirectory([second, first])).toEqual(buildOpeningDirectory([first, second]));
    expect(() => buildOpeningDirectory([first, first])).toThrow();
    expect(() => buildOpeningDirectory([{ ...first, openingPresetOrder: [completeId] }])).toThrow();
    expect(() => buildOpeningDirectory([{ ...first, openingPresetOrder: [completeId, completeId] }])).toThrow();
    const injected = release();
    Reflect.set(injected.openingPresets[completeId]!, 'source', 42);
    expect(() => buildOpeningDirectory([injected])).toThrow(zodIssue([], 'unrecognized_keys', { keys: ['source'] }));
  });
  it('inverts a directory into releases that rebuild it exactly', () => {
    const first = release();
    const second = { ...release(), packageId: packageId.replace('.openings', '.zeta'), version: '2.0.0', openingPresetOrder: [partialId, completeId] };
    const directory = buildOpeningDirectory([second, first]);
    const releases = openingDirectoryReleasesOf(directory);
    expect(buildOpeningDirectory([...releases.values()])).toEqual(directory);
    expect(releases.get(first.packageId)?.openingPresetOrder).toEqual(first.openingPresetOrder);
    expect(releases.get(second.packageId)?.openingPresetOrder).toEqual(second.openingPresetOrder);
  });
  it('publishes a legal empty directory when the selected latest release has no presets', () => {
    expect(buildOpeningDirectory([{ ...release(), openingPresets: {}, openingPresetOrder: [] }])).toEqual({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
  });
});
