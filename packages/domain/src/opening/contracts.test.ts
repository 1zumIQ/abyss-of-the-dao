import { describe, expect, it } from 'vitest';
import {
  OPENING_LINE_MAX_LENGTH, OPENING_NAME_MAX_LENGTH, OPENING_PARAGRAPH_MAX_LENGTH, OPENING_PRESET_MAX_BYTES, OPENING_TEXT_MAX_LENGTH,
  decodeLegacyOpeningPresets, openingEditableSchema, openingPresetDataSchema, openingPresetSchemaV1,
  openingPresetCollectionSchemaV1, openingPresetContentMapSchema, openingSchema, validateOpeningFirstText,
} from './contracts';

const entryId = 'entry_00000000-0000-7000-8000-000000000001';
const partial = (values: unknown) => ({ entryId, displayName: '青丘衣着', scope: 'partial', values });
/** A thrown ZodError, identified by one issue's path and code (plus any other issue fields given). */
const zodIssue = (path: readonly PropertyKey[], code: string, fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code, ...fields })]) });


describe('opening preset wire contracts', () => {
  it('preserves omitted, explicit-empty and empty-array meanings through JSON serialization', () => {
    const raw = partial({ protagonist: { appearance: '', techniques: [] }, companion: { clothing: '青衫' } });
    const result = openingPresetSchemaV1.parse({ schemaVersion: 1, data: JSON.parse(JSON.stringify(raw)), futureOptional: true });
    expect(result.data.values).toEqual({ protagonist: { appearance: '', techniques: [] }, companion: { clothing: '青衫' } });
    expect(result).not.toHaveProperty('futureOptional');
    expect(result.data.values.protagonist).not.toHaveProperty('name');
    expect(openingPresetSchemaV1.parse({ schemaVersion: 1, data: { ...raw, futureOptional: 'discarded' } }).data).not.toHaveProperty('futureOptional');
  });
  it('accepts complete, partial, scalar, paragraph, zero proficiency and a preset collection', () => {
    const data = openingPresetDataSchema.parse({ entryId, displayName: '青丘', scope: 'complete', values: {
      mode: 'simple', protagonist: { name: ' 林青 ', techniques: [{ name: '归元诀', description: '', proficiency: 0 }] },
    } });
    expect(data.values.protagonist?.name).toBe('林青');
    expect(openingPresetCollectionSchemaV1.parse({ schemaVersion: 1, data: { presets: [data] } }).data.presets).toEqual([data]);
  });
  it.each([
    {}, { protagonist: {} }, { protagonist: null }, { protagonist: { race: null } },
    { mode: 'simple', protagonist: { race: '人族' } }, { companion: { name: '__proto__' } },
    { protagonist: { fortunes: [{ name: '机缘', description: '' }, { name: ' 机缘 ', description: '不同' }] } },
    { protagonist: { techniques: [{ name: '功法', description: '', proficiency: Number.POSITIVE_INFINITY }] } },
    { protagonist: { techniques: [{ name: '功法', description: '', proficiency: 101 }] } },
    { companions: [{ name: '洛璃' }, { name: '洛璃' }] },
  ])('rejects invalid partial payload %#', (values) => {
    expect(openingPresetDataSchema.safeParse(partial(values)).success).toBe(false);
  });
  it('rejects unknown envelopes and complete bodies dependent on a current companion', () => {
    expect(openingPresetSchemaV1.safeParse({ schemaVersion: 2, data: partial({ protagonist: { race: '人族' } }) }).success).toBe(false);
    expect(openingPresetDataSchema.safeParse({ entryId, displayName: '完整', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' }, companion: { clothing: '青衣' } } }).success).toBe(false);
  });
  it('admits non-ASCII fields at their capacities and rejects one unit beyond them', () => {
    const name = '名'.repeat(OPENING_NAME_MAX_LENGTH);
    const companion = { name, race: '族'.repeat(OPENING_LINE_MAX_LENGTH), backstory: '汉'.repeat(OPENING_PARAGRAPH_MAX_LENGTH) };
    expect(openingPresetDataSchema.parse(partial({ companions: [companion] })).values.companions?.[0]).toEqual(companion);
    const scene = '景'.repeat(OPENING_TEXT_MAX_LENGTH);
    expect(openingPresetDataSchema.parse(partial({ opening: { kind: 'generated', scene } })).values.opening).toEqual({ kind: 'generated', scene });
    for (const values of [
      { companions: [{ ...companion, name: `${name}名` }] },
      { companions: [{ ...companion, race: '族'.repeat(OPENING_LINE_MAX_LENGTH + 1) }] },
      { companions: [{ ...companion, backstory: '汉'.repeat(OPENING_PARAGRAPH_MAX_LENGTH + 1) }] },
      { opening: { kind: 'generated', scene: '景'.repeat(OPENING_TEXT_MAX_LENGTH + 1) } },
    ]) {
      expect(openingPresetDataSchema.safeParse(partial(values)).success).toBe(false);
    }
  });
  it('enforces the UTF-8 body budget independently of character-field limits', () => {
    const paragraphBytes = OPENING_PARAGRAPH_MAX_LENGTH * 3;
    const companions = Array.from({ length: Math.ceil(OPENING_PRESET_MAX_BYTES / paragraphBytes) + 1 }, (_, index) => ({ name: `人物${index}`, backstory: '汉'.repeat(OPENING_PARAGRAPH_MAX_LENGTH) }));
    expect(openingPresetDataSchema.safeParse(partial({ companions })).success).toBe(false);
  });
  it('enforces the shared 64-preset MOD collection limit', () => {
    const items = Object.fromEntries(Array.from({ length: 64 }, (_, index) => [
      `entry_00000000-0000-7000-8000-${String(index).padStart(12, '0')}`,
      { displayName: '局部字段', scope: 'partial', values: { protagonist: { race: '人族' } } },
    ]));
    expect(openingPresetContentMapSchema.safeParse(items).success).toBe(true);
    expect(openingPresetContentMapSchema.safeParse({ ...items, 'entry_00000000-0000-7000-8000-000000000999': items[Object.keys(items)[0]!] }).success).toBe(false);
  });
  it('allows narrative Markdown and retains the fixed-preset text contract', () => {
    expect(validateOpeningFirstText('## 山门前\n\n你握紧了手中的剑。')).toEqual([]);
    for (const text of ['<UpdateVariable>更新</UpdateVariable>', '<div>开场</div>', '```text\n开场\n```', '{{setvar::x::1}}', '[重塑仙缘]', '']) {
      expect(validateOpeningFirstText(text).length).toBeGreaterThan(0);
    }
  });
  it('keeps a fixed first turn being edited that the fixed-opening format rejects, within the same bounds', () => {
    const pasted = { kind: 'fixed', text: '<p>A traveler reaches the gate.</p>' };
    expect(openingSchema.safeParse(pasted).error?.issues[0]).toMatchObject({ path: ['text'], params: { openingIssue: 'fixedOpeningFormat' } });
    expect(openingEditableSchema.parse(pasted)).toEqual(pasted);
    expect(() => openingEditableSchema.parse({ kind: 'fixed', text: '字'.repeat(OPENING_TEXT_MAX_LENGTH + 1) })).toThrow(zodIssue(['text'], 'too_big'));
    expect(() => openingEditableSchema.parse({ kind: 'fixed', text: '\uD800' })).toThrow(zodIssue(['text'], 'custom', { params: { openingIssue: 'malformedText' } }));
  });
  it('counts an astral character once in both the preset and first reply', () => {
    const text = '字'.repeat(OPENING_TEXT_MAX_LENGTH - 1) + '😀';
    expect(openingSchema.safeParse({ kind: 'fixed', text }).success).toBe(true);
    expect(validateOpeningFirstText(text, 'generated')).toEqual([]);
    expect(validateOpeningFirstText(text + '字', 'generated')).toEqual(['openingTextTooLong']);
  });
  it('accepts generated Tavern formatting while rejecting empty, oversized and placeholder replies', () => {
    for (const text of ['<UpdateVariable>[]</UpdateVariable>', '<div>开场</div>', '```html\n<div>开场</div>\n```', '{{user}}在山门前。']) {
      expect(validateOpeningFirstText(text, 'generated')).toEqual([]);
    }
    expect(validateOpeningFirstText('字'.repeat(OPENING_TEXT_MAX_LENGTH), 'generated')).toEqual([]);
    for (const text of ['', '  ', '字'.repeat(OPENING_TEXT_MAX_LENGTH + 1), '[重塑仙缘]']) {
      expect(validateOpeningFirstText(text, 'generated').length).toBeGreaterThan(0);
    }
  });
});

describe('original opening imports', () => {
  it('normalizes saved collections and both custom-fortune generations without draw proof', () => {
    const old = decodeLegacyOpeningPresets({
      '旧玉简': { currentMode: 'normal', charName: '林青', charRealmSelect: '筑基初期', hardModeSpiritRootValue: '天品 · 火灵根',
        charTechnique: '全文是功法设定，不猜名字。', customFortuneName: '福缘', customFortuneDesc: '旧格式',
        companionName: '洛璃', companionClass: '金丹', companionClothing: '青衫' },
    });
    expect(old[0]).toMatchObject({ scope: 'complete', displayName: '旧玉简', values: { mode: 'normal', protagonist: {
      name: '林青', realm: '筑基初期', techniques: [{ name: '自定义功法', description: '全文是功法设定，不猜名字。' }],
      fortunes: [{ name: '福缘', description: '旧格式' }],
    }, companions: [{ name: '洛璃', realm: '金丹', clothing: '青衫' }] } });
    expect(old[0]?.values).not.toHaveProperty('random');
    expect(decodeLegacyOpeningPresets([{ charName: '甲', customFortunes: [{ name: '新气运', desc: '新格式' }] }])[0]?.values.protagonist?.fortunes).toEqual([{ name: '新气运', description: '新格式' }]);
  });
  it('retains a companion-only partial without inventing a name or touching unknown legacy fields', () => {
    expect(decodeLegacyOpeningPresets({ companionClothing: '白衣', unexpected: '不可覆盖' })[0]).toMatchObject({ scope: 'partial', values: { companion: { clothing: '白衣' } } });
    expect(() => decodeLegacyOpeningPresets({ unknown: 'value' })).toThrow(zodIssue([], 'invalid_type'));
    expect(() => decodeLegacyOpeningPresets({ schemaVersion: 9, charName: '不得降级' })).toThrow(zodIssue(['schemaVersion'], 'custom'));
  });
});
