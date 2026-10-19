import {
  decodeLegacyOpeningPresets,
  openingPresetDataSchema,
  openingPresetSchemaV1,
  openingPresetCollectionSchemaV1,
  type OpeningPresetData,
} from '@daoyuan/catalog/opening/contracts';
import { v7 as uuidv7 } from 'uuid';
import { CreatorError, type CreatorMessageKey } from '../i18n';

export function decodeOpeningPresetImport(raw: string): OpeningPresetData[] {
  if (new TextEncoder().encode(raw).byteLength > 4 * 1024 * 1024) throw new CreatorError('The preset file is too large.');
  const input: unknown = JSON.parse(raw);
  const one = openingPresetSchemaV1.safeParse(input);
  if (one.success) return [one.data.data];
  const collection = openingPresetCollectionSchemaV1.safeParse(input);
  if (collection.success) return collection.data.data.presets;
  // A future/malformed Envelope must never fall back to the historical mapper.
  if (typeof input === 'object' && input !== null && 'schemaVersion' in input) throw new CreatorError('Unrecognized preset file version.');
  return decodeLegacyOpeningPresets(input).map((preset) => openingPresetDataSchema.parse({
    ...preset, entryId: `entry_${uuidv7()}`,
  }));
}

export function readLegacyOpeningPresets(storage: Storage): { presets: OpeningPresetData[]; warning: CreatorMessageKey | null } {
  try {
    const raw = storage.getItem('daoyuanCharacterPresets');
    if (!raw || raw === '{}') return { presets: [], warning: null };
    return { presets: decodeOpeningPresetImport(raw), warning: null };
  } catch {
    return { presets: [], warning: 'The legacy Jade Slip cannot be read. Its original content is preserved. Export the legacy storage value before repairing it.' };
  }
}
