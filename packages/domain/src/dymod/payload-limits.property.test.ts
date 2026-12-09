import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DYMOD_MAX_ARCHIVE_ENTRIES, getDymodEntryByteLimit } from '@daoyuan/domain/dymod/build-profile';
import { isDymodArchivePayloadPath } from '@daoyuan/domain/dymod/archive-profile';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, workshopEntryKindsAt } from '@daoyuan/domain/entry-content';
import { workshopEntryArchivePath } from '@daoyuan/domain/entry-content/facts';

import {
  createDymodPayloadSizeCheck,
  dymodPayloadFileByteLimit,
  DymodContentCompilerError,
} from './payload-limits';

const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789ab6';
// One path of every payload class the current archive reader admits.
const PAYLOAD_PATHS = [
  'README.md',
  'assets/theme.css',
  'assets/a_b-c.css',
  ...workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .map((kind) => workshopEntryArchivePath(kind, ENTRY_ID)),
];

function admits(files: readonly (readonly [string, number])[]): boolean {
  const check = createDymodPayloadSizeCheck();
  try {
    for (const [path, byteLength] of files) check(path, byteLength);
    return true;
  } catch (error) {
    if (!(error instanceof DymodContentCompilerError)) throw error;
    return false;
  }
}

describe('dymod payload size check', () => {
  it('for every payload path class, admits a file exactly up to the archive reader limit of its path', () => {
    for (const path of PAYLOAD_PATHS) {
      expect(isDymodArchivePayloadPath(path)).toBe(true);
      const readerLimit = getDymodEntryByteLimit(path);
      expect(readerLimit).toBeDefined();
      expect(dymodPayloadFileByteLimit(path)).toBe(readerLimit);
      expect(admits([[path, readerLimit!]])).toBe(true);
      expect(admits([[path, readerLimit! + 1]])).toBe(false);
    }
  });

  it('decides a file set independently of the order files are admitted in, and only rejects at its first offending prefix', () => {
    const fileArb = fc.tuple(
      fc.constantFrom(...PAYLOAD_PATHS),
      fc.oneof(fc.nat(4_096), fc.integer({ min: 256 * 1_024, max: 9 * 1_024 * 1_024 })),
    );
    fc.assert(
      fc.property(fc.array(fileArb, { maxLength: 12 }), fc.nat(), (files, rotation) => {
        const shift = files.length === 0 ? 0 : rotation % files.length;
        const reordered = [...files.slice(shift), ...files.slice(0, shift)].reverse();
        const accepted = admits(files);

        expect(admits(reordered)).toBe(accepted);
        // Prefix closure: a set the check admits never contains a rejected prefix.
        if (accepted) {
          for (let length = 0; length < files.length; length += 1) {
            expect(admits(files.slice(0, length))).toBe(true);
          }
        }
      }),
      { numRuns: 200, seed: 20261221 },
    );
  });

  it('admits exactly as many files as the archive reader holds beside its manifest', () => {
    const check = createDymodPayloadSizeCheck();
    let admitted = 0;
    expect(() => {
      for (;;) {
        check(PAYLOAD_PATHS[admitted % PAYLOAD_PATHS.length]!, 0);
        admitted += 1;
      }
    }).toThrow(DymodContentCompilerError);
    // The manifest is the archive's first entry.
    expect(admitted + 1).toBe(DYMOD_MAX_ARCHIVE_ENTRIES);
  });
});
