import { describe, expect, it } from 'vitest';

import {
  DYMOD_MAX_CSS_FILE_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_README_BYTES,
} from '@/modules/dymod/domain';

import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry } from './entry-mutations';
import {
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
} from './section-size';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function exactUtf8Bytes(byteLength: number): string {
  const multibyteCharacters = Math.floor(byteLength / 3);
  return `${'界'.repeat(multibyteCharacters)}${'x'.repeat(byteLength % 3)}`;
}

function createWorldbookEntry() {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    {
      entryId: () => entryId,
      regexId: () => '01890d57-02d8-4cc1-98a1-123456789abd',
    },
  );
  const entry = created.draft.entries[entryId];
  if (!entry || entry.type !== 'worldbook') {
    throw new Error('Expected a worldbook entry fixture');
  }
  return entry;
}

describe('Workshop authoring section size limits', () => {
  it('accepts the exact README UTF-8 limit and rejects one additional ASCII byte', () => {
    const exact = 'x'.repeat(DYMOD_MAX_README_BYTES);

    expect(workshopAuthoringTextByteLength(exact)).toBe(DYMOD_MAX_README_BYTES);
    expect(requireWorkshopAuthoringReadmeSize(exact)).toBe(DYMOD_MAX_README_BYTES);
    expect(() => requireWorkshopAuthoringReadmeSize(`${exact}x`)).toThrow(
      expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    );
  });

  it('counts multibyte CSS content as UTF-8 and preserves the exact boundary', () => {
    const exact = exactUtf8Bytes(DYMOD_MAX_CSS_FILE_BYTES);

    expect(workshopAuthoringTextByteLength(exact)).toBe(DYMOD_MAX_CSS_FILE_BYTES);
    expect(requireWorkshopAuthoringStyleSize(exact)).toBe(DYMOD_MAX_CSS_FILE_BYTES);
    expect(() => requireWorkshopAuthoringStyleSize(`${exact}x`)).toThrow(
      expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    );
  });

  it('uses canonical JSON bytes for entries, including JSON escaping', () => {
    const entry = createWorldbookEntry();
    const emptyBytes = workshopAuthoringCanonicalDocumentByteLength(entry);
    const escaped = {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, content: '"\n\\' },
      },
    };

    expect(workshopAuthoringCanonicalDocumentByteLength(escaped) - emptyBytes).toBe(6);

    const exact = {
      ...entry,
      content: {
        ...entry.content,
        worldbook: {
          ...entry.content.worldbook,
          content: 'x'.repeat(DYMOD_MAX_ENTRY_DOCUMENT_BYTES - emptyBytes),
        },
      },
    };
    expect(requireWorkshopAuthoringEntrySize(exact)).toBe(
      DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
    );
    expect(() => requireWorkshopAuthoringEntrySize({
      ...exact,
      content: {
        ...exact.content,
        worldbook: {
          ...exact.content.worldbook,
          content: `${exact.content.worldbook.content}x`,
        },
      },
    })).toThrow(expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }));
  });
});
