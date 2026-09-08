import type { CompanionFields, ProtagonistFields } from '@daoyuan/catalog/opening/contracts';

export const OPENING_MODE_LABELS = { simple: '简单', normal: '普通', hard: '困难' } as const;

export const PROTAGONIST_FIELDS = [
  { key: 'name', label: '姓名', maxLength: 128 },
  { key: 'gender', label: '性别' },
  { key: 'race', label: '种族' },
  { key: 'realm', label: '境界' },
  { key: 'spiritRoot', label: '灵根', paragraph: true },
  { key: 'identity', label: '身份', paragraph: true },
  { key: 'appearance', label: '容貌', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof ProtagonistFields>[];

export const COMPANION_FIELDS = [
  { key: 'name', label: '姓名', maxLength: 128 },
  { key: 'gender', label: '性别' },
  { key: 'race', label: '种族' },
  { key: 'realm', label: '境界' },
  { key: 'age', label: '年龄' },
  { key: 'appearance', label: '容貌', paragraph: true },
  { key: 'clothing', label: '衣着', paragraph: true },
  { key: 'personality', label: '性格', paragraph: true },
  { key: 'abilities', label: '能力', paragraph: true },
  { key: 'backstory', label: '背景', paragraph: true },
] as const satisfies readonly TextFieldDefinition<keyof CompanionFields>[];

type TextFieldDefinition<Key extends string> = Readonly<{
  key: Key;
  label: string;
  maxLength?: number;
  paragraph?: boolean;
}>;

export const OPENING_VALUE_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...PROTAGONIST_FIELDS, ...COMPANION_FIELDS].map(({ key, label }) => [key, label])),
  description: '描述', type: '类型', proficiency: '熟练度',
};
