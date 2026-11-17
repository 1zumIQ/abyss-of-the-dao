import { describe, expect, it } from 'vitest';
import {
  OPENING_PARAGRAPH_MAX_LENGTH,
  OPENING_PRESET_MAX_BYTES,
  OPENING_PRESETS_PER_PACKAGE,
  encodeOpeningPresetCollection,
  type OpeningPresetData,
} from '@daoyuan/domain/opening/contracts';
import { decodeOpeningPresetImport } from './legacy-presets';

/** An invalid v1 envelope is reported as unrecognized, with the collection's Zod issues as its cause. */
const rejectedAt = (path: (string | number)[], code: string) => expect.objectContaining({
  key: 'Unrecognized preset file version.',
  cause: expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) }),
});

const entryId = (index: number) => `entry_00000000-0000-7000-8000-${index.toString(16).padStart(12, '0')}`;

function preset(index: number, paragraphLength = OPENING_PARAGRAPH_MAX_LENGTH): OpeningPresetData {
  return {
    entryId: entryId(index),
    displayName: `Preset ${index}`,
    scope: 'partial',
    values: { protagonist: { appearance: 'a'.repeat(paragraphLength), identity: 'b'.repeat(paragraphLength) } },
  };
}

describe('opening preset imports', () => {
  it('roundtrips an exported collection larger than 4 MiB', () => {
    const presets = Array.from({ length: OPENING_PRESETS_PER_PACKAGE }, (_, index) => preset(index));
    const envelope = encodeOpeningPresetCollection(presets);
    const raw = JSON.stringify(envelope, null, 2);
    expect(new TextEncoder().encode(raw).byteLength).toBeGreaterThan(4 * 1024 * 1024);

    expect(decodeOpeningPresetImport(raw)).toEqual(presets);
  });

  it('keeps the domain collection count and field limits', () => {
    const tooMany = {
      schemaVersion: 1,
      data: { presets: Array.from({ length: OPENING_PRESETS_PER_PACKAGE + 1 }, (_, index) => preset(index, 1)) },
    };
    expect(() => decodeOpeningPresetImport(JSON.stringify(tooMany))).toThrow(rejectedAt(['data', 'presets'], 'too_big'));

    const oversizedPreset = {
      schemaVersion: 1,
      data: { presets: [preset(0, OPENING_PARAGRAPH_MAX_LENGTH + 1)] },
    };
    expect(() => decodeOpeningPresetImport(JSON.stringify(oversizedPreset)))
      .toThrow(rejectedAt(['data', 'presets', 0, 'values', 'protagonist', 'appearance'], 'too_big'));
  });

  it('rejects a preset exceeding the byte limit even when each field fits', () => {
    const oversized = preset(0);
    oversized.values.protagonist = {
      appearance: '甲'.repeat(OPENING_PARAGRAPH_MAX_LENGTH),
      identity: '乙'.repeat(OPENING_PARAGRAPH_MAX_LENGTH),
      spiritRoot: '丙'.repeat(OPENING_PARAGRAPH_MAX_LENGTH),
    };
    const raw = JSON.stringify({ schemaVersion: 1, data: { presets: [oversized] } });
    expect(new TextEncoder().encode(raw).byteLength).toBeGreaterThan(OPENING_PRESET_MAX_BYTES);
    expect(() => decodeOpeningPresetImport(raw)).toThrow(rejectedAt(['data', 'presets', 0], 'custom'));
  });
});
