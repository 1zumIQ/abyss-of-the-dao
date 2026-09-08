import {
  decodeLegacyOpeningPresets,
  openingPresetDataSchema,
  openingPresetSchemaV1,
  openingPresetCollectionSchemaV1,
  type OpeningPresetData,
} from '@daoyuan/catalog/opening/contracts';
import { v7 as uuidv7 } from 'uuid';

export function decodeOpeningPresetImport(raw: string): OpeningPresetData[] {
  if (new TextEncoder().encode(raw).byteLength > 4 * 1024 * 1024) throw new Error('预设文件过大。');
  const input: unknown = JSON.parse(raw);
  const one = openingPresetSchemaV1.safeParse(input);
  if (one.success) return [one.data.data];
  const collection = openingPresetCollectionSchemaV1.safeParse(input);
  if (collection.success) return collection.data.data.presets;
  // A future/malformed Envelope must never fall back to the historical mapper.
  if (typeof input === 'object' && input !== null && 'schemaVersion' in input) throw new Error('无法识别此预设文件版本。');
  return decodeLegacyOpeningPresets(input).map((preset) => openingPresetDataSchema.parse({
    ...preset, entryId: `entry_${uuidv7()}`,
  }));
}

export function readLegacyOpeningPresets(storage: Storage): { presets: OpeningPresetData[]; warning: string | null } {
  try {
    const raw = storage.getItem('daoyuanCharacterPresets');
    if (!raw || raw === '{}') return { presets: [], warning: null };
    return { presets: decodeOpeningPresetImport(raw), warning: null };
  } catch {
    return { presets: [], warning: '旧玉简无法读取，原始内容已保留。可先导出旧键原文再修复。' };
  }
}
