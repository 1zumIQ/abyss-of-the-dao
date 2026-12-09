import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  OPENING_PARAGRAPH_MAX_LENGTH,
  OPENING_PRESET_MAX_BYTES,
  openingPresetDataSchema,
} from '@daoyuan/domain/opening/contracts';

import { requireWorkshopAuthoringOpeningPresetsWriteSize } from './section-size';

const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789a01';
const encoder = new TextEncoder();

/**
 * A partial preset whose directory JSON (with its entry ID) is exactly
 * `targetBytes` long: `spice` carries characters JSON escapes or encodes in
 * several UTF-8 bytes, and ASCII filler makes up the rest.
 */
function presetOfDirectoryBytes(targetBytes: number, spice: string) {
  const build = (filler: number) => {
    const companions = [{ name: '同伴', backstory: spice }];
    for (let remaining = filler, index = 0; remaining > 0; index += 1) {
      const length = Math.min(remaining, OPENING_PARAGRAPH_MAX_LENGTH);
      companions.push({ name: `同伴${index}`, backstory: 'a'.repeat(length) });
      remaining -= length;
    }
    return { displayName: '开局', scope: 'partial' as const, values: { companions } };
  };
  const bytes = (preset: ReturnType<typeof build>) => encoder.encode(JSON.stringify({ ...preset, entryId: ENTRY_ID })).byteLength;
  // Each added paragraph costs its fixed JSON overhead once; settle the filler length by fixed point.
  let filler = Math.max(0, targetBytes - bytes(build(0)));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    filler = Math.max(0, filler + targetBytes - bytes(build(filler)));
  }
  const preset = build(filler);
  return { preset, bytes: bytes(preset) };
}

function writerAccepts(preset: object): boolean {
  try {
    requireWorkshopAuthoringOpeningPresetsWriteSize({
      openingPresets: { [ENTRY_ID]: preset } as never,
      openingPresetOrder: [ENTRY_ID],
    });
    return true;
  } catch {
    return false;
  }
}

const spiceArb = fc.array(fc.constantFrom('"', '\\', '\n', '\t', '\u0001', ' ', '名', '😀', '<', '&', 'é'), { maxLength: 24 })
  .map((characters) => characters.join(''));

describe('Opening preset write admission', () => {
  it('admits a preset exactly when the directory and export reader accepts it, at every size near the limit', () => {
    fc.assert(
      fc.property(fc.integer({ min: -48, max: 48 }), spiceArb, (offset, spice) => {
        const { preset, bytes } = presetOfDirectoryBytes(OPENING_PRESET_MAX_BYTES + offset, spice);
        const readerAccepts = openingPresetDataSchema.safeParse({ ...preset, entryId: ENTRY_ID }).success;

        expect(readerAccepts).toBe(bytes <= OPENING_PRESET_MAX_BYTES);
        expect(writerAccepts(preset)).toBe(readerAccepts);
      }),
      { numRuns: 120, seed: 20261218 },
    );
  });
});
