import * as z from 'zod';
import { isWellFormedUnicode } from '@daoyuan/schema/text';
import { createCurrentVersionedEnvelopeCodec, createUnversionedLegacySchema } from '@daoyuan/schema/versioned-envelope';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { openingIssueParams, type OpeningIssueCode } from './issues';

/** The alternate greeting that opens the Creator in a card; an opening's own first turn never holds it. */
export const OPENING_CREATOR_GREETING = '[重塑仙缘]';
export const OPENING_PRESET_MAX_BYTES = 256 * 1024;
export const OPENING_PRESETS_PER_PACKAGE = 64;
export const OPENING_NAME_MAX_LENGTH = 256;
export const OPENING_LINE_MAX_LENGTH = 2_048;
export const OPENING_PARAGRAPH_MAX_LENGTH = 32_768;
export const OPENING_TEXT_MAX_LENGTH = 65_536;
export const OPENING_PROFICIENCY_MIN = 0;
export const OPENING_PROFICIENCY_MAX = 100;
export const modeSchema = z.enum(['simple', 'normal', 'hard']);
export type Mode = z.infer<typeof modeSchema>;

// Same message as the shared text schema; the params give the preview a stable code.
const wellFormedUnicodeTextSchema = z.string().refine(isWellFormedUnicode, {
  message: 'Text must be well-formed Unicode', ...openingIssueParams('malformedText'),
});
const unsafeNames = new Set(['__proto__', 'prototype', 'constructor']);
export const openingNameSchema = wellFormedUnicodeTextSchema.trim().min(1).max(OPENING_NAME_MAX_LENGTH)
  .refine((name) => !unsafeNames.has(name), { message: 'The name cannot be used as an unsafe record key', ...openingIssueParams('unsafeName') });
const line = wellFormedUnicodeTextSchema.max(OPENING_LINE_MAX_LENGTH);
const paragraph = wellFormedUnicodeTextSchema.max(OPENING_PARAGRAPH_MAX_LENGTH);

export const fortuneSchema = z.object({ name: openingNameSchema, description: paragraph }).strict();
export const techniqueSchema = z.object({
  name: openingNameSchema,
  description: paragraph,
  type: line.optional(),
  realm: line.optional(),
  proficiency: z.number().finite().min(OPENING_PROFICIENCY_MIN).max(OPENING_PROFICIENCY_MAX).optional(),
}).strict();
export type Fortune = z.infer<typeof fortuneSchema>;
export type Technique = z.infer<typeof techniqueSchema>;

/** The form two opening item names are compared in: names that differ only in surrounding spaces are the same. */
export function openingNameKey(name: string): string {
  return name.trim();
}

export function openingUniqueNames<T extends { name: string }>(items: readonly T[]): boolean {
  return new Set(items.map((item) => openingNameKey(item.name))).size === items.length;
}

export const protagonistFieldsSchema = z.object({
  name: openingNameSchema.optional(),
  gender: line.optional(),
  race: line.optional(),
  appearance: paragraph.optional(),
  identity: paragraph.optional(),
  realm: line.optional(),
  spiritRoot: paragraph.optional(),
  techniques: z.array(techniqueSchema).refine(openingUniqueNames, { message: 'Duplicate technique name', ...openingIssueParams('duplicateTechniqueName') }).optional(),
  fortunes: z.array(fortuneSchema).refine(openingUniqueNames, { message: 'Duplicate fortune name', ...openingIssueParams('duplicateFortuneName') }).optional(),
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
/** The length limit of one optional profile text field, read from its schema. */
export function openingFieldMaxLength(field: z.ZodOptional<z.ZodString>): number {
  const { maxLength } = field.unwrap();
  if (maxLength === null) throw new TypeError('An opening text field needs a length limit.');
  return maxLength;
}
export const companionSchema = companionFieldsSchema.extend({ name: openingNameSchema });

const openingTextSchema = wellFormedUnicodeTextSchema.max(OPENING_TEXT_MAX_LENGTH);

function openingFormatIssues(text: string, kind: 'fixed' | 'generated'): OpeningIssueCode[] {
  const issues: OpeningIssueCode[] = [];
  // Generated replies follow the player's Tavern preset and World Info rules.
  // Keep the shipped fixed-preset contract separate from those runtime replies.
  if (kind === 'fixed') {
    if (/<\/?[A-Za-z!][^>]*>/u.test(text)) issues.push('openingTextHtml');
    if (/`{3,}|~{3,}/u.test(text)) issues.push('openingTextCodeFence');
    if (/\{\{/u.test(text)) issues.push('openingTextVariableControls');
  }
  if (text.includes(OPENING_CREATOR_GREETING)) issues.push('openingTextCreatorPlaceholder');
  return issues;
}

export function validateOpeningFirstText(text: string, kind: 'fixed' | 'generated' = 'fixed'): OpeningIssueCode[] {
  const issues: OpeningIssueCode[] = [];
  if (!text.trim()) issues.push('openingTextEmpty');
  const result = openingTextSchema.safeParse(text);
  if (result.error?.issues.some(issue => issue.code === 'too_big')) issues.push('openingTextTooLong');
  return [...issues, ...openingFormatIssues(text, kind)];
}

const generatedOpeningSchema = z.object({ kind: z.literal('generated'), scene: openingTextSchema }).strict();
export const openingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), text: openingTextSchema
    .refine((text) => !text.trim() || openingFormatIssues(text, 'fixed').length === 0, {
      message: 'A fixed opening must use plain text or basic Markdown', ...openingIssueParams('fixedOpeningFormat'),
    }) }).strict(),
  generatedOpeningSchema,
]);
/** An opening while it is being edited: a fixed first turn may still break the format rules that Start and presets enforce. */
export const openingEditableSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), text: openingTextSchema }).strict(),
  generatedOpeningSchema,
]);
type EditableOpening = z.infer<typeof openingEditableSchema>;
/** The text an opening holds, whichever kind it is. */
export function openingBody(opening: EditableOpening): string {
  return opening.kind === 'fixed' ? opening.text : opening.scene;
}
export function openingOfKind(kind: EditableOpening['kind'], body: string): EditableOpening {
  return kind === 'fixed' ? { kind, text: body } : { kind, scene: body };
}
export const openingPatchSchema = z.object({
  protagonist: protagonistFieldsSchema.optional(),
  companions: z.array(companionSchema).refine(openingUniqueNames, { message: 'Duplicate companion name', ...openingIssueParams('duplicateCompanionName') }).optional(),
  opening: openingSchema.optional(),
}).strict();
export const openingPartialValuesSchema = openingPatchSchema.extend({
  companion: companionFieldsSchema.optional(),
}).refine((value) => (
  value.opening !== undefined
  || Object.values(value.protagonist ?? {}).some((field) => field !== undefined)
  || Object.values(value.companion ?? {}).some((field) => field !== undefined)
  || (value.companions?.length ?? 0) > 0
), { message: 'A partial preset must provide at least one field or item', ...openingIssueParams('emptyPartialPreset') });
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

export const presetSizeError = { message: `Preset content exceeds ${OPENING_PRESET_MAX_BYTES / 1024} KiB`, ...openingIssueParams('presetTooLarge') };
export function fitsPresetSize(value: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength <= OPENING_PRESET_MAX_BYTES;
}

/** Inline MOD value: the collection key owns entryId. This is a new v2 MOD field. */
export const openingPresetContentSchema = z.discriminatedUnion('scope', [
  completeContentSchema, partialContentSchema,
]).refine(fitsPresetSize, presetSizeError);
export const openingPresetContentMapSchema = z.record(entryIdSchema, openingPresetContentSchema)
  .refine((presets) => Object.keys(presets).length <= OPENING_PRESETS_PER_PACKAGE, 'Each mod may contain at most 64 opening presets');

/** Directory / hand-export body; does not contain chat identity or random proof. */
export const openingPresetDataSchema = z.discriminatedUnion('scope', [
  completeContentSchema.extend({ entryId: entryIdSchema }).strip(),
  partialContentSchema.extend({ entryId: entryIdSchema }).strip(),
]).refine(fitsPresetSize, presetSizeError);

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

/**
 * Read-only legacy import. It returns shareable values and never grants draw
 * eligibility. The original card's local archive had no size limit, so each
 * save is recovered on its own and an unusable one is skipped.
 */
export function decodeLegacyOpeningPresets(input: unknown): OpeningPresetContent[] {
  createUnversionedLegacySchema(z.unknown()).parse(input);
  const single = legacyOpeningSchema.safeParse(input);
  const entries: [string, unknown][] = single.success ? [['原版开局', input]]
    : Array.isArray(input) ? input.map((value, index) => [`原版开局 ${index + 1}`, value])
      : Object.entries(z.record(z.string(), z.unknown()).parse(input));
  if (!entries.length) throw new Error('The built-in preset collection is empty');
  const presets: OpeningPresetContent[] = [];
  let firstError: unknown;
  for (const [displayName, raw] of entries) {
    try { presets.push(decodeLegacyOpeningPreset(displayName, raw)); }
    catch (error) { firstError ??= error; }
  }
  if (!presets.length) throw firstError;
  return presets;
}

/** The original card writes several drawn fortunes as `【A】 & 【B】`, with their descriptions joined by blank lines. */
function legacyDrawnFortunes(names: string, descriptions: string): Fortune[] {
  const drawn = [...names.matchAll(/【([^【】]+)】/gu)].map(([, name]) => name!.trim()).filter(Boolean);
  if (drawn.length < 2) return [{ name: names.trim().replace(/^【([^【】]+)】$/u, '$1'), description: descriptions }];
  const parts = descriptions.split('\n\n');
  return drawn.map((name, index) => ({ name, description: parts.length === drawn.length ? parts[index]! : index ? '' : descriptions }));
}

function decodeLegacyOpeningPreset(displayName: string, raw: unknown): OpeningPresetContent {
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
  // The original form saves every companion field, blank when there is no companion.
  for (const [key, field] of Object.entries(companionMappings)) {
    const value = legacy[key as keyof typeof companionMappings];
    if (value?.trim()) companion[field] = value;
  }
  const mode = legacy.currentMode ?? 'simple';
  const realm = mode === 'normal' ? legacy.charRealmSelect : legacy.charRealm;
  if (realm !== undefined) protagonist.realm = realm;
  // The historical result may be viewed as text but importing it never restores the local draw state.
  if (!protagonist.spiritRoot && legacy.hardModeSpiritRootValue) protagonist.spiritRoot = legacy.hardModeSpiritRootValue;
  if (legacy.charTechnique?.trim()) protagonist.techniques = [{ name: '自定义功法', description: legacy.charTechnique }];
  // As in the original card, custom fortunes replace the drawn ones.
  const custom = (legacy.customFortunes?.length ? legacy.customFortunes
    : [{ name: legacy.customFortuneName ?? '', desc: legacy.customFortuneDesc ?? '' }])
    .filter((fortune) => fortune.name.trim() || fortune.desc.trim())
    .map((fortune) => ({ name: fortune.name.trim() || '未名气运', description: fortune.desc.trim() }));
  const fortunes: Fortune[] = custom.length ? custom
    : legacy.fortuneNameDisplay?.trim() && legacy.charFortune?.trim() ? legacyDrawnFortunes(legacy.fortuneNameDisplay, legacy.charFortune) : [];
  if (fortunes.length) protagonist.fortunes = fortunes;
  const values: OpeningPartialValues = { protagonist };
  if (companion.name) values.companions = [companionSchema.parse(companion)];
  else if (Object.keys(companion).length) values.companion = companion;
  if (protagonist.name && !values.companion) {
    return openingPresetContentSchema.parse({ displayName: displayName.trim(), scope: 'complete', values: { ...values, mode } });
  }
  return openingPresetContentSchema.parse({ displayName: displayName.trim(), scope: 'partial', values });
}
