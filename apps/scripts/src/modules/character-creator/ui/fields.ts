import type { AtomicField } from '@daoyuan/catalog/opening/directory';

export const steps = [
  { title: '人物与模式', subtitle: '从名字开始，写下此世的来处。' },
  { title: '修行与气运', subtitle: '一门所学，一份天命，由此踏上仙途。' },
  { title: '同行之人', subtitle: '天地辽阔，与谁共赴这一程。' },
  { title: '情景与开场', subtitle: '落笔之处，便是故事的开始。' },
  { title: '开局总览', subtitle: '再看一眼此世的你，然后启程。' },
] as const;
export const modeLabels = { simple: '简单', normal: '普通', hard: '困难' } as const;
export const modeDescriptions = {
  simple: '自由设定境界、灵根、气运与同行之人，按你的心意开启故事。',
  normal: '灵根须抽取，气运从原版候选中选择；境界可选，道侣暂不可用。',
  hard: '从未修炼起步，灵根最多抽取 3 次，气运最多抽取 5 次。',
} as const;
export const companionFields = [
  { key: 'name', label: '姓名', max: 128 }, { key: 'gender', label: '性别', max: 512 },
  { key: 'race', label: '种族', max: 512 }, { key: 'realm', label: '境界', max: 512 },
  { key: 'age', label: '年龄', max: 512 }, { key: 'personality', label: '性格', max: 8192, multiline: true },
  { key: 'appearance', label: '容貌', max: 8192, multiline: true },
  { key: 'clothing', label: '衣着', max: 8192, multiline: true },
  { key: 'abilities', label: '能力', max: 8192, multiline: true },
  { key: 'backstory', label: '背景', max: 8192, multiline: true },
] as const;
export const atomicLabels: Partial<Record<AtomicField, string>> = {
  protagonist: '人物资料', 'protagonist.name': '姓名', 'protagonist.gender': '性别',
  'protagonist.race': '种族', 'protagonist.appearance': '容貌', 'protagonist.identity': '身份',
  'protagonist.realm': '境界', 'protagonist.spiritRoot': '灵根',
  'protagonist.techniques': '功法', 'protagonist.fortunes': '气运',
  companions: '完整道侣', companion: '道侣资料', opening: '情景与开场',
};
for (const field of companionFields) {
  atomicLabels[`companion.${field.key}`] = field.label;
  atomicLabels[`companions.${field.key}`] = field.label;
}
export const stepCategories: readonly (readonly AtomicField[])[] = [
  ['protagonist', 'protagonist.name', 'protagonist.gender', 'protagonist.race', 'protagonist.identity', 'protagonist.realm', 'protagonist.spiritRoot', 'protagonist.appearance'],
  ['protagonist.techniques', 'protagonist.fortunes'],
  ['companions', 'companion', ...companionFields.map((field) => `companion.${field.key}` as AtomicField), ...companionFields.map((field) => `companions.${field.key}` as AtomicField), 'protagonist.name', 'protagonist.gender', 'protagonist.race', 'protagonist.appearance', 'protagonist.realm'],
  ['opening'], [],
];
export function fieldStep(field: string): number {
  if (field.startsWith('compan')) return 2;
  if (field === 'opening' || field.startsWith('opening.')) return 3;
  if (/fortune|technique|random\.(cheat|ero|heavy|custom|selected|candidates)/i.test(field)) return 1;
  return 0;
}
export function summarizeValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if ('kind' in value && value.kind === 'fixed' && 'text' in value) return `固定开场 · ${String(value.text)}`;
  if ('kind' in value && value.kind === 'generated' && 'scene' in value) return `情景生成 · ${String(value.scene)}`;
  const parts: string[] = [];
  for (const key of ['name', 'race', 'gender', 'realm', 'identity', 'description', 'appearance', 'clothing', 'personality', 'age', 'abilities', 'backstory']) {
    if (key in value) { const field: unknown = Reflect.get(value, key); if (typeof field === 'string' && field.trim()) parts.push(field); }
  }
  return parts.join(' · ');
}
