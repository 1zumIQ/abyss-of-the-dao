import { ccText } from '../i18n';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
} from '@daoyuan/domain/opening/contracts';
import type { AtomicField } from '@daoyuan/domain/opening/directory';

/** The four editing steps; the overview sits beside them instead of being a step. */
export const steps = [
  { get title() { return ccText('Character and mode'); }, get shortTitle() { return ccText('Profile'); }, get lede() { return ccText('The mode decides whether spirit roots, fortunes and companions are chosen or rolled.'); } },
  { get title() { return ccText('Training and fortune'); }, get shortTitle() { return ccText('Training'); }, get lede() { return ccText('Fortunes follow the mode’s rules. Techniques can change at any time.'); } },
  { get title() { return ccText('Companions'); }, get shortTitle() { return ccText('Partners'); }, get lede() { return ccText('Written into the opening with your character. Easy mode only.'); } },
  { get title() { return ccText('Scene and opening'); }, get shortTitle() { return ccText('Opening'); }, get lede() { return ccText('The first turn starts here.'); } },
] as const;
export const modeLabels = { get simple() { return ccText('Easy'); }, get normal() { return ccText('Normal'); }, get hard() { return ccText('Hard'); } } as const;
export const modeDescriptions = {
  get simple() { return ccText('Customize everything, including spirit roots, fortunes, and companions.'); },
  get normal() { return ccText('Roll spirit roots and fortunes using the original rules. Companions are unavailable.'); },
  get hard() { return ccText('Start as a mortal: up to 3 spirit root rolls and 5 fortune rolls. Companions are unavailable.'); },
} as const;
export const companionFields = [
  { key: 'name', get label() { return ccText('Name'); }, max: OPENING_NAME_MAX_LENGTH }, { key: 'gender', get label() { return ccText('Gender'); }, max: OPENING_LINE_MAX_LENGTH },
  { key: 'race', get label() { return ccText('Race'); }, max: OPENING_LINE_MAX_LENGTH }, { key: 'realm', get label() { return ccText('Realm'); }, max: OPENING_LINE_MAX_LENGTH },
  { key: 'age', get label() { return ccText('Age'); }, max: OPENING_LINE_MAX_LENGTH }, { key: 'personality', get label() { return ccText('Personality'); }, max: OPENING_PARAGRAPH_MAX_LENGTH, multiline: true },
  { key: 'appearance', get label() { return ccText('Appearance'); }, max: OPENING_PARAGRAPH_MAX_LENGTH, multiline: true },
  { key: 'clothing', get label() { return ccText('Clothing'); }, max: OPENING_PARAGRAPH_MAX_LENGTH, multiline: true },
  { key: 'abilities', get label() { return ccText('Abilities'); }, max: OPENING_PARAGRAPH_MAX_LENGTH, multiline: true },
  { key: 'backstory', get label() { return ccText('Backstory'); }, max: OPENING_PARAGRAPH_MAX_LENGTH, multiline: true },
] as const;
export const atomicLabels: Partial<Record<AtomicField, string>> = {
  get protagonist() { return ccText('Character profile'); }, get ['protagonist.name']() { return ccText('Name'); }, get ['protagonist.gender']() { return ccText('Gender'); },
  get ['protagonist.race']() { return ccText('Race'); }, get ['protagonist.appearance']() { return ccText('Appearance'); }, get ['protagonist.identity']() { return ccText('Identity'); },
  get ['protagonist.realm']() { return ccText('Realm'); }, get ['protagonist.spiritRoot']() { return ccText('Spirit root'); },
  get ['protagonist.techniques']() { return ccText('Techniques'); }, get ['protagonist.fortunes']() { return ccText('Fortunes'); },
  get companions() { return ccText('Complete companions'); }, get companion() { return ccText('Companion profile'); }, get opening() { return ccText('Scene and opening'); },
};
for (const field of companionFields) {
  Object.defineProperty(atomicLabels, `companion.${field.key}`, { get: () => field.label });
  Object.defineProperty(atomicLabels, `companions.${field.key}`, { get: () => field.label });
}
export function presetTitleFor(field: AtomicField): string {
  switch (field) {
    case 'protagonist.techniques': return ccText('Technique presets');
    case 'protagonist.fortunes': return ccText('Fortune presets');
    case 'protagonist': return ccText('Character profile presets');
    case 'companions': return ccText('Companion presets');
    case 'companion': return ccText('Companion profile presets');
    case 'companion.abilities':
    case 'companions.abilities': return ccText('Ability presets');
    default: return ccText('{label} presets', { label: atomicLabels[field] ?? ccText('Field') });
  }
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
  if ('kind' in value && value.kind === 'fixed' && 'text' in value) return `${ccText('Fixed opening · ')}${String(value.text)}`;
  if ('kind' in value && value.kind === 'generated' && 'scene' in value) return `${ccText('Generated opening ·')}${String(value.scene)}`;
  const parts: string[] = [];
  for (const key of ['name', 'race', 'gender', 'realm', 'identity', 'description', 'appearance', 'clothing', 'personality', 'age', 'abilities', 'backstory']) {
    if (key in value) { const field: unknown = Reflect.get(value, key); if (typeof field === 'string' && field.trim()) parts.push(field); }
  }
  return parts.join(' · ');
}

const presetValueFields = [
  { key: 'name', get label() { return ccText('Name'); } }, { key: 'race', get label() { return ccText('Race'); } },
  { key: 'gender', get label() { return ccText('Gender'); } }, { key: 'realm', get label() { return ccText('Realm'); } },
  { key: 'age', get label() { return ccText('Age'); } }, { key: 'type', get label() { return ccText('Type'); } },
  { key: 'proficiency', get label() { return ccText('Proficiency'); } },
  { key: 'spiritRoot', get label() { return ccText('Spirit root'); } },
  { key: 'identity', get label() { return ccText('Identity'); } },
  { key: 'appearance', get label() { return ccText('Appearance'); } },
  { key: 'clothing', get label() { return ccText('Clothing'); } },
  { key: 'personality', get label() { return ccText('Personality'); } },
  { key: 'description', get label() { return ccText('Description'); } },
  { key: 'abilities', get label() { return ccText('Abilities'); } },
  { key: 'backstory', get label() { return ccText('Backstory'); } },
  { key: 'text', get label() { return ccText('Opening text'); } },
  { key: 'scene', get label() { return ccText('Scene description'); } },
] as const;

/** Label each field without flattening paragraphs into a single summary. */
export function describePresetValue(value: unknown, label = ccText('Content')) {
  if (typeof value === 'string') return [{ key: 'text', label, text: value, multiline: value.length > 48 || value.includes('\n') }];
  if (!value || typeof value !== 'object') return [];
  return presetValueFields.flatMap((field) => {
    const input: unknown = Reflect.get(value, field.key);
    const text = typeof input === 'string' ? input : field.key === 'proficiency' && typeof input === 'number' ? `${input}%` : '';
    return text.trim() ? [{ key: field.key, label: field.label, text, multiline: text.length > 48 || text.includes('\n') }] : [];
  });
}
