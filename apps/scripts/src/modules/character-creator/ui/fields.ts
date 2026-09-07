import type { AtomicField } from '@daoyuan/catalog/opening/directory';

export const steps = [
  { title: '人物与模式' },
  { title: '修行与气运' },
  { title: '道侣' },
  { title: '情景与开场' },
  { title: '开局总览' },
] as const;
export const modeLabels = { simple: '简单', normal: '普通', hard: '困难' } as const;
export const modeDescriptions = {
  simple: '所有内容均可自由设定，包括灵根、气运与道侣。',
  normal: '灵根与气运通过原版抽取获得，不能添加道侣。',
  hard: '从凡人起步：灵根最多抽取 3 次、气运最多 5 次，不能添加道侣。',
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

const presetValueFields = [
  { key: 'name', label: '姓名' }, { key: 'race', label: '种族' },
  { key: 'gender', label: '性别' }, { key: 'realm', label: '境界' },
  { key: 'age', label: '年龄' }, { key: 'type', label: '类型' },
  { key: 'proficiency', label: '熟练度' },
  { key: 'spiritRoot', label: '灵根' },
  { key: 'identity', label: '身份' },
  { key: 'appearance', label: '容貌' },
  { key: 'clothing', label: '衣着' },
  { key: 'personality', label: '性格' },
  { key: 'description', label: '说明' },
  { key: 'abilities', label: '能力' },
  { key: 'backstory', label: '背景' },
  { key: 'text', label: '开场正文' },
  { key: 'scene', label: '情景描述' },
] as const;

/** Label each field without flattening paragraphs into a single summary. */
export function describePresetValue(value: unknown, label = '内容') {
  if (typeof value === 'string') return [{ key: 'text', label, text: value, multiline: value.length > 48 || value.includes('\n') }];
  if (!value || typeof value !== 'object') return [];
  return presetValueFields.flatMap((field) => {
    const input: unknown = Reflect.get(value, field.key);
    const text = typeof input === 'string' ? input : field.key === 'proficiency' && typeof input === 'number' ? `${input}%` : '';
    return text.trim() ? [{ key: field.key, label: field.label, text, multiline: text.length > 48 || text.includes('\n') }] : [];
  });
}
