import { describe, expect, it } from 'vitest';
import {
  OPENING_PARAGRAPH_MAX_LENGTH,
  OPENING_PRESETS_PER_PACKAGE,
  encodeOpeningPresetCollection,
  type OpeningPresetData,
} from '@daoyuan/domain/opening/contracts';
import { decodeOpeningPresetImport } from './legacy-presets';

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
  it.each(['compact', 'pretty'])('imports a valid collection larger than 4 MiB in %s form', (format) => {
    const presets = Array.from({ length: OPENING_PRESETS_PER_PACKAGE }, (_, index) => preset(index));
    const envelope = encodeOpeningPresetCollection(presets);
    const raw = JSON.stringify(envelope, null, format === 'pretty' ? 2 : undefined);
    expect(new TextEncoder().encode(raw).byteLength).toBeGreaterThan(4 * 1024 * 1024);

    const decoded = decodeOpeningPresetImport(raw);
    expect(decoded).toHaveLength(OPENING_PRESETS_PER_PACKAGE);
    expect(decoded[0]).toMatchObject({ entryId: entryId(0), scope: 'partial' });
    expect(decoded.at(-1)).toMatchObject({ entryId: entryId(OPENING_PRESETS_PER_PACKAGE - 1), scope: 'partial' });
    expect(decoded[0]!.values.protagonist?.appearance).toHaveLength(OPENING_PARAGRAPH_MAX_LENGTH);
  });

  it('keeps the domain collection count and per-preset limits', () => {
    const tooMany = {
      schemaVersion: 1,
      data: { presets: Array.from({ length: OPENING_PRESETS_PER_PACKAGE + 1 }, (_, index) => preset(index, 1)) },
    };
    expect(() => decodeOpeningPresetImport(JSON.stringify(tooMany))).toThrow();

    const oversizedPreset = {
      schemaVersion: 1,
      data: { presets: [preset(0, OPENING_PARAGRAPH_MAX_LENGTH + 1)] },
    };
    expect(() => decodeOpeningPresetImport(JSON.stringify(oversizedPreset))).toThrow();
  });
});
