export const FORTUNE_CATEGORIES = [
  { id: 'true', label: '真气运', sourcePool: 'trueFortunePresets' },
  { id: 'restricted', label: '普通气运', sourcePool: 'restrictedFortunePresets' },
  { id: 'female', label: '女性向', sourcePool: 'femaleEroPresets' },
  { id: 'neutral', label: '中性向', sourcePool: 'neutralEroPresets' },
  { id: 'male', label: '男性向', sourcePool: 'maleEroPresets' },
  { id: 'heavy-female', label: '女性向重口', sourcePool: 'heavyEroFemalePresets' },
  { id: 'heavy', label: '重口', sourcePool: 'heavyEroPresets' },
  { id: 'tiandao', label: '天道伴生气运', sourcePool: 'tiandaoBonusFortunes', roots: 'normalTiandao' },
  { id: 'jiuqi', label: '玖柒伴生气运', sourcePool: 'jiuqiBonusFortunes', roots: 'jiuqiTiandao' },
] as const;

export type FortuneCategoryId = (typeof FORTUNE_CATEGORIES)[number]['id'];
export type FortuneSourcePool = (typeof FORTUNE_CATEGORIES)[number]['sourcePool'];

export function displayFortuneName(name: string): string {
  return name.replace(/^真·/, '');
}

export function emptyFortuneCategoryCounts(): Record<FortuneCategoryId, number> {
  return Object.fromEntries(
    FORTUNE_CATEGORIES.map((category) => [category.id, 0]),
  ) as Record<FortuneCategoryId, number>;
}
