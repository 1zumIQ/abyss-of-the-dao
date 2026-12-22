import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import {
  decodeLegacyOpeningPresets,
  openingPresetDataSchema,
  openingPresetSchemaV1,
  openingPresetCollectionSchemaV1,
  type OpeningPresetData,
} from '@daoyuan/domain/opening/contracts';
import { v7 as uuidv7 } from 'uuid';
import { CreatorError, type CreatorMessageKey } from '../i18n';
import { openingChatDraftCodec, openingRecoveryCodec } from './contracts';

export function decodeOpeningPresetImport(raw: string): OpeningPresetData[] {
  const input: unknown = JSON.parse(raw);
  const one = openingPresetSchemaV1.safeParse(input);
  if (one.success) return [one.data.data];
  const collection = openingPresetCollectionSchemaV1.safeParse(input);
  if (collection.success) return collection.data.data.presets;
  // A future/malformed Envelope must never fall back to the historical mapper.
  if (typeof input === 'object' && input !== null && 'schemaVersion' in input) {
    // The save dialog's draft backup holds a chat draft or its recovery record.
    if (openingChatDraftCodec.safeDecode(input).success || openingRecoveryCodec.safeDecode(input).success) {
      throw new CreatorError('This file is a chat draft backup, not a preset. It cannot be imported here; keep it to recover the draft.');
    }
    // A known version with invalid content reports its fields.
    if (input.schemaVersion === 1) {
      const data = 'data' in input ? input.data : undefined;
      throw typeof data === 'object' && data !== null && 'presets' in data ? collection.error : one.error;
    }
    const future = typeof input.schemaVersion === 'number' && input.schemaVersion > 1;
    const key = future ? 'This preset file is from a newer version. Update the creator to import it.' : 'Unrecognized preset file version.';
    throw new CreatorError(key, undefined, `${key} Received schemaVersion: ${JSON.stringify(input.schemaVersion)}.`, { cause: future ? undefined : collection.error });
  }
  return decodeLegacyOpeningPresets(input).map((preset) => openingPresetDataSchema.parse({
    ...preset, entryId: workshopEntryId(uuidv7()),
  }));
}

/** The original card's own save, as stored. */
export function readRawLegacyOpeningPresets(storage: Storage): string | null {
  return storage.getItem('daoyuanCharacterPresets');
}

export function readLegacyOpeningPresets(storage: Storage): { presets: OpeningPresetData[]; warning: CreatorMessageKey | null } {
  try {
    const raw = readRawLegacyOpeningPresets(storage);
    if (!raw || raw === '{}') return { presets: [], warning: null };
    return { presets: decodeOpeningPresetImport(raw), warning: null };
  } catch (error) {
    // The stored value stays untouched; keep the reason in the local console.
    console.warn('[DaoYuan Character Creator] The legacy save could not be read:', error);
    return { presets: [], warning: 'The legacy Jade Slip cannot be read. Its original content is preserved. Export the legacy storage value before repairing it.' };
  }
}
