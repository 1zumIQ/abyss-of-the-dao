import { z } from 'zod';
import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import {
  workshopDymodPackageDisplayNameSchemaV1,
  workshopDymodPackageIdSchemaV1,
  workshopDymodVersionSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts';
import { openingPresetDataSchema, type OpeningPresetData } from './contracts';

export const OPENING_DIRECTORY_MAX_BYTES = 8 * 1024 * 1024;
export const directorySourceSchema = z.object({
  packageId: workshopDymodPackageIdSchemaV1,
  version: workshopDymodVersionSchemaV1,
  displayName: workshopDymodPackageDisplayNameSchemaV1,
});
export type DirectorySource = z.infer<typeof directorySourceSchema>;

/** This allowlist is also the complete getter table; no dynamic property paths. */
const directGetters = {
  protagonist: (preset: OpeningPresetData) => {
    if (!preset.values.protagonist) return undefined;
    const profile = { ...preset.values.protagonist };
    delete profile.fortunes;
    delete profile.techniques;
    return profile;
  },
  companion: (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion : undefined,
  opening: (preset: OpeningPresetData) => preset.values.opening,
  'protagonist.name': (preset: OpeningPresetData) => preset.values.protagonist?.name,
  'protagonist.gender': (preset: OpeningPresetData) => preset.values.protagonist?.gender,
  'protagonist.race': (preset: OpeningPresetData) => preset.values.protagonist?.race,
  'protagonist.appearance': (preset: OpeningPresetData) => preset.values.protagonist?.appearance,
  'protagonist.identity': (preset: OpeningPresetData) => preset.values.protagonist?.identity,
  'protagonist.realm': (preset: OpeningPresetData) => preset.values.protagonist?.realm,
  'protagonist.spiritRoot': (preset: OpeningPresetData) => preset.values.protagonist?.spiritRoot,
  'companion.name': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.name : undefined,
  'companion.gender': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.gender : undefined,
  'companion.race': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.race : undefined,
  'companion.appearance': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.appearance : undefined,
  'companion.clothing': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.clothing : undefined,
  'companion.personality': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.personality : undefined,
  'companion.age': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.age : undefined,
  'companion.abilities': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.abilities : undefined,
  'companion.backstory': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.backstory : undefined,
  'companion.realm': (preset: OpeningPresetData) => preset.scope === 'partial' ? preset.values.companion?.realm : undefined,
};
const itemGetters = {
  'protagonist.fortunes': (preset: OpeningPresetData, index: number) => preset.values.protagonist?.fortunes?.[index],
  'protagonist.techniques': (preset: OpeningPresetData, index: number) => preset.values.protagonist?.techniques?.[index],
  companions: (preset: OpeningPresetData, index: number) => preset.values.companions?.[index],
  'companions.name': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.name,
  'companions.gender': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.gender,
  'companions.race': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.race,
  'companions.appearance': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.appearance,
  'companions.clothing': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.clothing,
  'companions.personality': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.personality,
  'companions.age': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.age,
  'companions.abilities': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.abilities,
  'companions.backstory': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.backstory,
  'companions.realm': (preset: OpeningPresetData, index: number) => preset.values.companions?.[index]?.realm,
};
export type DirectField = keyof typeof directGetters;
export type ItemField = keyof typeof itemGetters;
export type AtomicField = DirectField | ItemField;
export type ProtagonistScalar = Exclude<DirectField, 'protagonist' | 'companion' | 'opening' | `companion.${string}`> extends `protagonist.${infer Field}` ? Field : never;
export const OPENING_DIRECT_FIELDS = Object.freeze(Object.keys(directGetters) as DirectField[]);
export const OPENING_ITEM_FIELDS = Object.freeze(Object.keys(itemGetters) as ItemField[]);
const coordinateSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const itemRefSchema = z.object({ presetIndex: coordinateSchema, itemIndex: coordinateSchema }).strict();
export type ItemRef = Readonly<z.infer<typeof itemRefSchema>>;
export type AtomicOptions = Partial<Record<DirectField, readonly number[]>> & Partial<Record<ItemField, readonly ItemRef[]>>;

export function hasOpeningAtomicValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (value === null || value === undefined) return false;
  if (typeof value === 'object') {
    if ('kind' in value && value.kind === 'fixed') return 'text' in value && hasOpeningAtomicValue(value.text);
    if ('kind' in value && value.kind === 'generated') return 'scene' in value && hasOpeningAtomicValue(value.scene);
    return Object.values(value).some(hasOpeningAtomicValue);
  }
  return typeof value === 'number' && Number.isFinite(value);
}

/** Return values from one body; callers copy when applying them to a draft. */
export function getOpeningDirectValue(preset: OpeningPresetData, field: DirectField) {
  return directGetters[field](preset);
}
export function getOpeningItemValue(preset: OpeningPresetData, field: ItemField, itemIndex: number) {
  return itemGetters[field](preset, itemIndex);
}
export function getOpeningItemCount(preset: OpeningPresetData, field: ItemField): number {
  if (field === 'protagonist.fortunes') return preset.values.protagonist?.fortunes?.length ?? 0;
  if (field === 'protagonist.techniques') return preset.values.protagonist?.techniques?.length ?? 0;
  return preset.values.companions?.length ?? 0;
}

const atomsShape = {
  ...Object.fromEntries(OPENING_DIRECT_FIELDS.map((field) => [field, z.array(coordinateSchema).optional()])),
  ...Object.fromEntries(OPENING_ITEM_FIELDS.map((field) => [field, z.array(itemRefSchema).optional()])),
};
export const atomicOptionsSchema = z.object(atomsShape).strict() as z.ZodType<AtomicOptions>;
const directoryPresetSchema = z.discriminatedUnion('scope', [
  openingPresetDataSchema.options[0].extend({ source: coordinateSchema }),
  openingPresetDataSchema.options[1].extend({ source: coordinateSchema }),
]).superRefine((preset, context) => {
  const body = { entryId: preset.entryId, displayName: preset.displayName, scope: preset.scope, values: preset.values };
  const result = openingPresetDataSchema.safeParse(body);
  if (!result.success) for (const issue of result.error.issues) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
});

const directorySchema = createEnvelopeSchema(1,
  z.object({ sources: z.array(directorySourceSchema), presets: z.array(directoryPresetSchema), atoms: atomicOptionsSchema }),
);
export type OpeningDirectoryV1 = z.infer<typeof directorySchema>;

const openingDirectoryDataSchema = directorySchema.shape.data.superRefine((data, context) => {
  const { sources, presets, atoms } = data;
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  const envelopeByteLength = new TextEncoder().encode(JSON.stringify(data)).byteLength + '{"schemaVersion":1,"data":}'.length;
  if (envelopeByteLength > OPENING_DIRECTORY_MAX_BYTES) issue('Opening directory exceeds 8 MiB');
  if (new Set(sources.map((source) => source.packageId)).size !== sources.length) issue('Duplicate directory source');
  const identities = new Set<string>();
  for (const preset of presets) {
    if (!sources[preset.source]) issue('Preset source does not exist');
    const identity = `${preset.source}:${preset.entryId}`;
    if (identities.has(identity)) issue('Duplicate preset ID within a source');
    identities.add(identity);
  }
  for (const field of OPENING_DIRECT_FIELDS) {
    const refs = atoms[field] ?? [];
    const seen = new Set(refs);
    if (seen.size !== refs.length) issue(`Duplicate atomic reference: ${field}`);
    for (const index of refs) {
      const preset = presets[index];
      if (!preset || !hasOpeningAtomicValue(getOpeningDirectValue(preset, field))) issue(`Invalid atomic reference: ${field}`);
    }
    presets.forEach((preset, index) => {
      if (hasOpeningAtomicValue(getOpeningDirectValue(preset, field)) && !seen.has(index)) issue(`Missing atomic reference: ${field}`);
    });
  }
  for (const field of OPENING_ITEM_FIELDS) {
    const refs = atoms[field] ?? [];
    const seen = new Set(refs.map((ref) => `${ref.presetIndex}:${ref.itemIndex}`));
    if (seen.size !== refs.length) issue(`Duplicate atomic reference: ${field}`);
    for (const ref of refs) {
      const preset = presets[ref.presetIndex];
      if (!preset || !hasOpeningAtomicValue(getOpeningItemValue(preset, field, ref.itemIndex))) issue(`Invalid atomic reference: ${field}`);
    }
    presets.forEach((preset, presetIndex) => {
      for (let itemIndex = 0; itemIndex < getOpeningItemCount(preset, field); itemIndex += 1) {
        if (hasOpeningAtomicValue(getOpeningItemValue(preset, field, itemIndex)) && !seen.has(`${presetIndex}:${itemIndex}`)) issue(`Missing atomic reference: ${field}`);
      }
    });
  }
});
// First published directory lineage; future versions must retain its reachable reader.
export const openingDirectoryCodec = createCurrentVersionedEnvelopeCodec({ schemaVersion: 1, dataSchema: openingDirectoryDataSchema });
export const openingDirectorySchemaV1 = openingDirectoryCodec.currentSchema;

/** Detach a selected body from directory coordinates before applying or exporting it. */
export function getOpeningDirectoryPreset(directory: OpeningDirectoryV1, presetIndex: number): OpeningPresetData {
  const index = coordinateSchema.parse(presetIndex);
  const preset = directory.data.presets[index];
  if (!preset) throw new Error('Preset reference does not exist');
  const body = { entryId: preset.entryId, displayName: preset.displayName, scope: preset.scope, values: preset.values };
  return openingPresetDataSchema.parse(body);
}

export function getOpeningAtomicValue(directory: OpeningDirectoryV1, field: AtomicField, ref: number | ItemRef) {
  if (Object.hasOwn(directGetters, field)) {
    const index = coordinateSchema.parse(ref);
    const preset = directory.data.presets[index];
    if (!preset || !directory.data.atoms[field as DirectField]?.includes(index)) throw new Error('Atomic reference does not exist');
    return getOpeningDirectValue(preset, field as DirectField);
  }
  if (!Object.hasOwn(itemGetters, field)) throw new Error('Unknown atomic field');
  const item = itemRefSchema.parse(ref);
  const preset = directory.data.presets[item.presetIndex];
  if (!preset || !directory.data.atoms[field as ItemField]?.some((candidate) => candidate.presetIndex === item.presetIndex && candidate.itemIndex === item.itemIndex)) throw new Error('Atomic reference does not exist');
  return getOpeningItemValue(preset, field as ItemField, item.itemIndex);
}
