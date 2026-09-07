import { describe, expect, it } from 'vitest';

import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry } from './entry-mutations';
import {
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringChangedSliceSizes,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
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
    const exact = 'x'.repeat(WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES);

    expect(workshopAuthoringTextByteLength(exact)).toBe(
      WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
    );
    expect(requireWorkshopAuthoringReadmeSize(exact)).toBe(
      WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
    );
    expect(() => requireWorkshopAuthoringReadmeSize(`${exact}x`)).toThrow(
      expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    );
  });

  it('counts multibyte CSS content as UTF-8 and preserves the exact boundary', () => {
    const exact = exactUtf8Bytes(WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES);

    expect(workshopAuthoringTextByteLength(exact)).toBe(
      WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
    );
    expect(requireWorkshopAuthoringStyleSize(exact)).toBe(
      WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
    );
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
          content: 'x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyBytes),
        },
      },
    };
    expect(requireWorkshopAuthoringEntrySize(exact)).toBe(
      WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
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


it('rejects an oversized inline preset collection at the authoritative slice write guard', () => {
  const openingPresets = Object.fromEntries(Array.from({ length: 64 }, (_, index) => {
    const id = `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
    return [id, { displayName: `预设${index}`, scope: 'partial' as const, values: { opening: { kind: 'fixed' as const, text: '界'.repeat(16_000) } } }];
  }));
  const draft = { ...createBlankAuthoringDraft('预设集'), openingPresets, ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: Object.keys(openingPresets) } };
  expect(() => requireWorkshopAuthoringChangedSliceSizes(draft, [{ kind: 'opening_presets', itemKey: '' }])).toThrow(expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }));
});
