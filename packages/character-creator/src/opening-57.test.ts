// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getCardManifestCoreVersionLineage, OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { getOpeningBuiltinData, validateOpeningRandomState } from '@daoyuan/card-data/opening';
import { openingModeRules, validateOpeningRandomRules } from '@daoyuan/rules/opening';
import { createOpeningSettingEntries } from './host/opening-setting';
import { createOpeningStatData } from './host/initial-state';
import { openingChatDraftCodec, openingRecoveryCodec } from './persistence/contracts';
import pendingV3 from './persistence/fixtures/chat-draft-v3-pending-5.3.0.json';
import { drawOpeningFortunes, drawOpeningRoots, drawOpeningSpiritRoot, setOpeningRandomOptions } from './random';
import { openingFortunes } from './opening-fortunes';

const expanded = OPENING_CORE_VERSIONS.filter((version) => getCardManifestCoreVersionLineage(version).includes('5.7.0'));
function sequence(...numbers: number[]) {
  return () => numbers.shift() ?? 0;
}

describe('opening rules by card version', () => {
  it('keeps the original limits on every card before 5.7.0', () => {
    for (const version of OPENING_CORE_VERSIONS.slice(0, OPENING_CORE_VERSIONS.indexOf('5.7.0'))) {
      expect(openingModeRules('normal', version)).toMatchObject({ spiritRootRolls: 10, batchRoots: false });
      expect(openingModeRules('hard', version)).toMatchObject({ spiritRootRolls: 3, cheat: false, mixedFortunes: false });
    }
    expect(openingModeRules('hard')).toEqual(openingModeRules('hard', '5.6.0'));
    expect(openingModeRules('hard', '99.0.0')).toEqual(openingModeRules('hard', '5.6.0'));
  });

  it('gives 5.7.0 and every later registered opening card the expanded limits', () => {
    expect(expanded).toEqual(OPENING_CORE_VERSIONS.slice(OPENING_CORE_VERSIONS.indexOf('5.7.0')));
    for (const version of expanded) {
      expect(openingModeRules('normal', version)).toMatchObject({ spiritRootRolls: 20, batchRoots: true });
      expect(openingModeRules('hard', version)).toMatchObject({ spiritRootRolls: 5, cheat: true, mixedFortunes: true });
    }
  });
});

describe.each(expanded)('%s spirit roots and companion fortunes', (version) => {
  const config = getOpeningBuiltinData(version).spiritRootConfig;

  it.each([
    [0.996, config.normalTiandao!, config.tiandaoBonusFortunes!],
    [0.998, config.jiuqiTiandao!, config.jiuqiBonusFortunes!],
  ] as const)('draws all ten distinct attributes at %s with their source effects', (roll, roots, bonuses) => {
    expect(new Set(roots).size).toBe(10);
    roots.forEach((attribute, index) => {
      const draft = drawOpeningSpiritRoot(createOpeningDraft('normal'), version, sequence(roll, (index + 0.5) / 10));
      const bonus = bonuses[attribute]!;
      expect(draft.random.spiritRootResult).toContain(attribute);
      expect(draft.random.spiritRootResult).toContain(bonus.name);
      expect(validateOpeningRandomState(version, draft)).toEqual([]);
      expect(validateOpeningRandomState('5.6.0', draft)).not.toEqual([]);
      expect(createOpeningSettingEntries(draft, version).at(-1)?.content).toContain(bonus.desc);
      expect(createOpeningStatData(draft, version)).toHaveProperty(['主角', '气运', bonus.name, '剩余次数'], 1);
      expect(openingFortunes(drawOpeningSpiritRoot(draft, version, () => 0), version)).toEqual([]);
    });
  });
  it('matches custom roots with source priority and avoids duplicate or stale bonuses', () => {
    const draft = createOpeningDraft();
    draft.protagonist.spiritRoot = '时空灵根、彼岸灵根';
    const name = config.jiuqiBonusFortunes!.彼岸灵根!.name;
    expect(openingFortunes(draft, version)[0]?.name).toBe(name);
    expect(openingFortunes(draft, '5.6.0')).toEqual([]);
    draft.protagonist.fortunes.push({ name, description: 'custom' });
    expect(openingFortunes(draft, version)).toEqual(draft.protagonist.fortunes);
  });
  it('selects the highest rank in easy mode without spending a roll', () => {
    const { next, results } = drawOpeningRoots(createOpeningDraft(), version, 100, sequence(0.997, 0, 0.999, 0));
    expect(results).toHaveLength(100);
    expect(next.protagonist.spiritRoot).toContain('彼岸灵根');
    expect(next.random.spiritRootRolls).toBe(0);
    expect(validateOpeningRandomRules(next, version)).toEqual([]);
  });
  it('persists a single ten-roll across reload and allows ten more singles', () => {
    const { next } = drawOpeningRoots(createOpeningDraft('normal'), version, 10, () => 0);
    const encoded = openingChatDraftCodec.encode({ values: next, step: 0, pending: null });
    expect(encoded.schemaVersion).toBe(6);
    let draft = openingChatDraftCodec.decode(encoded).data.values;
    expect(() => drawOpeningRoots(draft, version, 10)).toThrow();
    for (let i = 0; i < 10; i++) draft = drawOpeningSpiritRoot(draft, version, () => 0);
    expect(validateOpeningRandomRules(draft, version)).toEqual([]);
    expect(validateOpeningRandomRules(draft, '5.6.0')).not.toEqual([]);
    expect(() => drawOpeningSpiritRoot(draft, version)).toThrow();
    const pending = openingChatDraftCodec.decode(pendingV3).data.pending!;
    const recovery = openingRecoveryCodec.encode({ step: 0, pending: { ...pending, target: { ...pending.target, coreVersion: version }, values: draft } });
    expect(recovery.schemaVersion).toBe(2);
    expect(openingRecoveryCodec.decode(recovery).data.pending.values.random).toEqual(draft.random);
  });
  it('supports five hard rolls and five mixed candidates including the full true pool', () => {
    let draft = setOpeningRandomOptions(createOpeningDraft('hard'), { cheat: true, ero: true }, version);
    for (let i = 0; i < 5; i++) draft = drawOpeningSpiritRoot(draft, version, () => 0);
    expect(() => drawOpeningSpiritRoot(draft, version)).toThrow();
    const drawn = drawOpeningFortunes(draft, version, sequence(0.01, 0.999, 0.06, 0, 0.2, 0.1, 0.3, 0.2, 0.4, 0.3));
    expect(drawn.random.candidates).toHaveLength(5);
    expect(drawn.random.candidates[0]?.fortune.name).toBe(getOpeningBuiltinData(version).trueFortunePresets.at(-1)?.name);
    expect(drawn.random.candidates[1]?.kind).toBe('ero');
    expect(validateOpeningRandomState(version, drawn)).toEqual([]);
    expect(validateOpeningRandomRules(drawn, version)).toEqual([]);
  });
});
