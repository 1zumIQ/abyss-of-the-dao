import { z } from 'zod';
import { wellFormedUnicodeTextSchema } from '@daoyuan/schema/text';
import { createCurrentVersionedEnvelopeCodec, createUnversionedLegacySchema } from '@daoyuan/schema/versioned-envelope';
import {
  workshopDymodEntityDisplayNameSchemaV1,
  workshopDymodEntryIdSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';

export const OPENING_PRESET_MAX_BYTES = 64 * 1024;
export const OPENING_PRESETS_PER_PACKAGE = 64;
export const modeSchema = z.enum(['simple', 'normal', 'hard']);
export type Mode = z.infer<typeof modeSchema>;

const unsafeNames = new Set(['__proto__', 'prototype', 'constructor']);
export const openingNameSchema = wellFormedUnicodeTextSchema.trim().min(1).max(128)
  .refine((name) => !unsafeNames.has(name), 'The name cannot be used as an unsafe record key');
const line = wellFormedUnicodeTextSchema.max(512);
const paragraph = wellFormedUnicodeTextSchema.max(8192);

export const fortuneSchema = z.object({ name: openingNameSchema, description: paragraph }).strict();
export const techniqueSchema = z.object({
  name: openingNameSchema,
  description: paragraph,
  type: line.optional(),
  realm: line.optional(),
  proficiency: z.number().finite().min(0).max(100).optional(),
}).strict();
export type Fortune = z.infer<typeof fortuneSchema>;
export type Technique = z.infer<typeof techniqueSchema>;

export function openingUniqueNames<T extends { name: string }>(items: readonly T[]): boolean {
  return new Set(items.map((item) => item.name.trim())).size === items.length;
}

export const protagonistFieldsSchema = z.object({
  name: openingNameSchema.optional(),
  gender: line.optional(),
  race: line.optional(),
  appearance: paragraph.optional(),
  identity: paragraph.optional(),
  realm: line.optional(),
  spiritRoot: paragraph.optional(),
  techniques: z.array(techniqueSchema).refine(openingUniqueNames, 'Duplicate technique name').optional(),
  fortunes: z.array(fortuneSchema).refine(openingUniqueNames, 'Duplicate fortune name').optional(),
}).strict();
export const companionFieldsSchema = z.object({
  name: openingNameSchema.optional(),
  gender: line.optional(),
  race: line.optional(),
  appearance: paragraph.optional(),
  clothing: paragraph.optional(),
  personality: paragraph.optional(),
  age: line.optional(),
  abilities: paragraph.optional(),
  backstory: paragraph.optional(),
  realm: line.optional(),
}).strict();
export const companionSchema = companionFieldsSchema.extend({ name: openingNameSchema });
export function validateOpeningFirstText(text: string, kind: 'fixed' | 'generated' = 'fixed'): string[] {
  const issues: string[] = [];
  if (!text.trim()) issues.push('Opening text cannot be empty');
  if (text.length > 16384) issues.push('Opening text exceeds 16384 characters');
  // Generated replies follow the player's Tavern preset and World Info rules.
  // Keep the shipped fixed-preset contract separate from those runtime replies.
  if (kind === 'fixed') {
    if (/<\/?[A-Za-z!][^>]*>/u.test(text)) issues.push('Opening text cannot contain raw HTML or variable control blocks');
    if (/`{3,}|~{3,}/u.test(text)) issues.push('Opening text cannot contain code fences');
    if (/\{\{/u.test(text)) issues.push('Opening text cannot contain variable controls or creator placeholders');
  }
  if (/\[重塑仙缘\]/u.test(text)) issues.push('Opening text cannot contain creator placeholders');
  return issues;
}

export const openingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), text: wellFormedUnicodeTextSchema.max(16384)
    .refine((text) => !text.trim() || validateOpeningFirstText(text).length === 0, 'A fixed opening must use plain text or basic Markdown') }).strict(),
  z.object({ kind: z.literal('generated'), scene: wellFormedUnicodeTextSchema.max(16384) }).strict(),
]);
export const openingPatchSchema = z.object({
  protagonist: protagonistFieldsSchema.optional(),
  companions: z.array(companionSchema).refine(openingUniqueNames, 'Duplicate companion name').optional(),
  opening: openingSchema.optional(),
}).strict();
export const openingPartialValuesSchema = openingPatchSchema.extend({
  companion: companionFieldsSchema.optional(),
}).refine((value) => (
  value.opening !== undefined
  || Object.values(value.protagonist ?? {}).some((field) => field !== undefined)
  || Object.values(value.companion ?? {}).some((field) => field !== undefined)
  || (value.companions?.length ?? 0) > 0
), 'A partial preset must provide at least one field or item');
const completeValuesSchema = openingPatchSchema.extend({
  mode: modeSchema,
  protagonist: protagonistFieldsSchema.extend({ name: openingNameSchema }),
});
const metadata = { displayName: workshopDymodEntityDisplayNameSchemaV1 };
const completeContentSchema = z.object({
  ...metadata, scope: z.literal('complete'), values: completeValuesSchema,
}).strict();
const partialContentSchema = z.object({
  ...metadata, scope: z.literal('partial'), values: openingPartialValuesSchema,
}).strict();

function fitsPresetSize(value: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength <= OPENING_PRESET_MAX_BYTES;
}

/** Inline MOD value: the collection key owns entryId. This is a new v2 MOD field. */
export const openingPresetContentSchema = z.discriminatedUnion('scope', [
  completeContentSchema, partialContentSchema,
]).refine(fitsPresetSize, 'Preset content exceeds 64 KiB');
export const openingPresetContentMapSchema = z.record(workshopDymodEntryIdSchemaV1, openingPresetContentSchema)
  .refine((presets) => Object.keys(presets).length <= OPENING_PRESETS_PER_PACKAGE, 'Each mod may contain at most 64 opening presets');

/** Directory / hand-export body; does not contain chat identity or random proof. */
export const openingPresetDataSchema = z.discriminatedUnion('scope', [
  completeContentSchema.extend({ entryId: workshopDymodEntryIdSchemaV1 }).strip(),
  partialContentSchema.extend({ entryId: workshopDymodEntryIdSchemaV1 }).strip(),
]).refine(fitsPresetSize, 'Preset content exceeds 64 KiB');

// New hand-export lineages have no historical Envelope versions. Legacy card files
// have a separate explicit importer and cannot be mistaken for a future Envelope.
export const openingPresetCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1, dataSchema: openingPresetDataSchema,
});
export const openingPresetSchemaV1 = openingPresetCodec.currentSchema;
export const openingPresetCollectionCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    presets: z.array(openingPresetDataSchema).max(OPENING_PRESETS_PER_PACKAGE)
      .refine((presets) => new Set(presets.map((preset) => preset.entryId)).size === presets.length,
        'Duplicate preset ID'),
  }),
});
export const openingPresetCollectionSchemaV1 = openingPresetCollectionCodec.currentSchema;

export type ProtagonistFields = z.infer<typeof protagonistFieldsSchema>;
export type CompanionFields = z.infer<typeof companionFieldsSchema>;
export type Companion = z.infer<typeof companionSchema>;
export type Opening = z.infer<typeof openingSchema>;
export type OpeningPatch = z.infer<typeof openingPatchSchema>;
export type OpeningPartialValues = z.infer<typeof openingPartialValuesSchema>;
export type OpeningPresetContent = z.infer<typeof openingPresetContentSchema>;
export type OpeningPresetData = z.infer<typeof openingPresetDataSchema>;
export type OpeningPresetV1 = z.infer<typeof openingPresetSchemaV1>;
export type OpeningPresetCollectionV1 = z.infer<typeof openingPresetCollectionSchemaV1>;

export function encodeOpeningPreset(preset: OpeningPresetData): OpeningPresetV1 {
  return openingPresetCodec.encode(preset);
}
export function encodeOpeningPresetCollection(presets: readonly OpeningPresetData[]): OpeningPresetCollectionV1 {
  return openingPresetCollectionCodec.encode({ presets: [...presets] });
}

const legacyText = wellFormedUnicodeTextSchema.max(16384).optional();
const legacyOpeningSchema = z.object({
  currentMode: modeSchema.optional(), hardModeSpiritRootValue: legacyText,
  charName: legacyText, charGender: legacyText, charRace: legacyText, charAppearance: legacyText,
  charRealm: legacyText, charRealmSelect: legacyText, charIdentity: legacyText,
  charSpiritRoot: legacyText, charTechnique: legacyText,
  fortuneNameDisplay: legacyText, charFortune: legacyText,
  customFortuneName: legacyText, customFortuneDesc: legacyText,
  customFortunes: z.array(z.object({ name: z.string(), desc: z.string() })).optional(),
  companionName: legacyText, companionGender: legacyText, companionRace: legacyText,
  companionAppearance: legacyText, companionClothing: legacyText, companionClass: legacyText,
  companionPersonality: legacyText, companionAge: legacyText,
  companionAbilities: legacyText, companionBackstory: legacyText,
}).refine((value) => Object.keys(value).length > 0, 'Unrecognized built-in opening preset');

/** Read-only legacy import. It returns shareable values and never grants draw eligibility. */
export function decodeLegacyOpeningPresets(input: unknown): OpeningPresetContent[] {
  createUnversionedLegacySchema(z.unknown()).parse(input);
  const single = legacyOpeningSchema.safeParse(input);
  const entries: [string, unknown][] = single.success ? [['原版开局', input]]
    : Array.isArray(input) ? input.map((value, index) => [`原版开局 ${index + 1}`, value])
      : Object.entries(z.record(z.string(), z.unknown()).parse(input));
  if (!entries.length || entries.length > OPENING_PRESETS_PER_PACKAGE) throw new Error('The built-in preset collection is empty or exceeds 64 presets');
  return entries.map(([displayName, raw]) => {
    const legacy = legacyOpeningSchema.parse(raw);
    const protagonist: ProtagonistFields = {};
    const companion: CompanionFields = {};
    const protagonistMappings = {
      charName: 'name', charGender: 'gender', charRace: 'race', charAppearance: 'appearance',
      charIdentity: 'identity', charSpiritRoot: 'spiritRoot',
    } as const;
    const companionMappings = {
      companionName: 'name', companionGender: 'gender', companionRace: 'race', companionAppearance: 'appearance',
      companionClothing: 'clothing', companionClass: 'realm', companionPersonality: 'personality',
      companionAge: 'age', companionAbilities: 'abilities', companionBackstory: 'backstory',
    } as const;
    for (const [key, field] of Object.entries(protagonistMappings)) {
      const value = legacy[key as keyof typeof protagonistMappings];
      if (value !== undefined && (field !== 'name' || value.trim())) protagonist[field] = value;
    }
    for (const [key, field] of Object.entries(companionMappings)) {
      const value = legacy[key as keyof typeof companionMappings];
      if (value !== undefined && (field !== 'name' || value.trim())) companion[field] = value;
    }
    const mode = legacy.currentMode ?? 'simple';
    const realm = mode === 'normal' ? legacy.charRealmSelect : legacy.charRealm;
    if (realm !== undefined) protagonist.realm = realm;
    // The historical result may be viewed as text but importing it never restores the local draw state.
    if (!protagonist.spiritRoot && legacy.hardModeSpiritRootValue) protagonist.spiritRoot = legacy.hardModeSpiritRootValue;
    if (legacy.charTechnique?.trim()) protagonist.techniques = [{ name: '自定义功法', description: legacy.charTechnique }];
    const fortunes: Fortune[] = [];
    if (legacy.fortuneNameDisplay?.trim() && legacy.charFortune?.trim()) {
      fortunes.push({ name: legacy.fortuneNameDisplay.trim().replace(/^【([^【】]+)】$/u, '$1'), description: legacy.charFortune });
    }
    const custom = legacy.customFortunes?.length ? legacy.customFortunes
      : legacy.customFortuneName?.trim() ? [{ name: legacy.customFortuneName, desc: legacy.customFortuneDesc ?? '' }] : [];
    for (const fortune of custom) if (fortune.name.trim()) fortunes.push({ name: fortune.name, description: fortune.desc });
    if (fortunes.length) protagonist.fortunes = fortunes;
    const values: OpeningPartialValues = { protagonist };
    if (companion.name) values.companions = [companionSchema.parse(companion)];
    else if (Object.keys(companion).length) values.companion = companion;
    if (protagonist.name && !values.companion) {
      return openingPresetContentSchema.parse({ displayName: displayName.trim(), scope: 'complete', values: { ...values, mode } });
    }
    return openingPresetContentSchema.parse({ displayName: displayName.trim(), scope: 'partial', values });
  });
}
