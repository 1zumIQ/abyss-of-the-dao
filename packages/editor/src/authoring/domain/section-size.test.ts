import { describe, expect, it } from 'vitest';
import { encodeOpeningPreset, OPENING_PARAGRAPH_MAX_LENGTH, OPENING_PRESET_MAX_BYTES, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';
import { getOpeningDirectoryPreset } from '@daoyuan/domain/opening/directory';
import { DYMOD_ARCHIVE_WRITER_PROFILE } from '@daoyuan/domain/dymod/build-profile';
import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@daoyuan/workshop-governance/identity/domain';
import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import {
  requireWorkshopAuthoringEntrySize,
  requireWorkshopAuthoringChangedSliceSizes,
  requireWorkshopAuthoringDraftSectionSizes,
  requireWorkshopAuthoringOpeningPresetsSize,
  requireWorkshopAuthoringReadmeSize,
  requireWorkshopAuthoringStyleSize,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
  workshopAuthoringCanonicalDocumentByteLength,
  workshopAuthoringTextByteLength,
} from '@daoyuan/editor/domain/section-size';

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
  if (!entry || entry.type !== 'worldbook' || entry.operation !== 'add') {
    throw new Error('Expected a worldbook addition fixture');
  }
  return entry;
}

describe('Workshop authoring section size limits', () => {
  it.each(['complete', 'partial'] as const)('admits %s presets at the directory/export limit and rejects one extra byte before saving', (scope) => {
    const values = {
      protagonist: { name: '林青', appearance: '界'.repeat(OPENING_PARAGRAPH_MAX_LENGTH), identity: '界'.repeat(OPENING_PARAGRAPH_MAX_LENGTH) },
      opening: { kind: 'generated' as const, scene: '"\n\\' },
    };
    const preset = scope === 'complete'
      ? { displayName: '边界预设', scope, values: { ...values, mode: 'simple' as const } }
      : { displayName: '边界预设', scope, values };
    preset.values.opening.scene += 'x'.repeat(OPENING_PRESET_MAX_BYTES - workshopAuthoringCanonicalDocumentByteLength({ ...preset, entryId }));
    const content = openingPresetContentSchema.parse(preset);
    const draft = {
      ...createBlankAuthoringDraft('预设集'),
      openingPresets: { [entryId]: content },
      ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [entryId], scriptOrder: [] },
    };
    expect(() => requireWorkshopAuthoringChangedSliceSizes(draft, [{ kind: 'opening_presets', itemKey: '' }])).not.toThrow();
    const directory = buildOpeningDirectory([{
      packageId: 'mod:pub_v1_00000000000000000000000000000000.openings',
      version: '1.0.0', displayName: '预设集',
      openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder,
    }]);
    const exported = encodeOpeningPreset(getOpeningDirectoryPreset(directory, 0));
    expect(exported.data).toEqual({ ...content, entryId });
    expect(workshopAuthoringCanonicalDocumentByteLength(exported.data)).toBe(OPENING_PRESET_MAX_BYTES);

    preset.values.opening.scene += 'x';
    // Existing inline bytes remain readable; only new authoring writes are restricted.
    draft.openingPresets[entryId] = openingPresetContentSchema.parse(preset);
    expect(() => requireWorkshopAuthoringDraftSectionSizes(draft)).not.toThrow();
    expect(() => requireWorkshopAuthoringOpeningPresetsSize({
      openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder,
    })).not.toThrow();
    expect(() => requireWorkshopAuthoringChangedSliceSizes(draft, [{ kind: 'opening_presets', itemKey: '' }])).toThrow(
      expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    );
  });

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


describe('script entry budget', () => {
  const scriptEntry = (code: string) => ({
    type: 'script' as const,
    content: {
      name: 'Large script',
      enabled: true,
      content: code,
      info: '',
      button: { enabled: true, buttons: [] },
      data: {},
      export_with: { data: true, button: true },
    },
  });

  it('is the writer gate: above the shipped 1 MiB and inside every limit that follows it', () => {
    const MiB = 1024 * 1024;
    expect(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES).toBeGreaterThan(1 * MiB);
    // The archive writer profile, which the readers already admit, compiles what authors can save.
    expect(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES)
      .toBeLessThanOrEqual(DYMOD_ARCHIVE_WRITER_PROFILE.limits.maxEntryDocumentBytes);
    // One saved entry fits the account's unpublished-content quota.
    expect(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES).toBeLessThanOrEqual(WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES);
    // The editor reads an entry back through one browser JSON response, with its read envelope.
    const readEnvelopeBytes = 64 * 1024;
    expect(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES + readEnvelopeBytes)
      .toBeLessThanOrEqual(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);
  });

  it('accepts a script at the exact budget, above the shipped limit, and rejects one more byte', () => {
    const emptyBytes = workshopAuthoringCanonicalDocumentByteLength(scriptEntry(''));
    const exact = scriptEntry('x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyBytes));

    expect(workshopAuthoringCanonicalDocumentByteLength(exact)).toBe(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES);
    expect(requireWorkshopAuthoringEntrySize(exact)).toBeGreaterThan(1024 * 1024);
    expect(() => requireWorkshopAuthoringEntrySize(scriptEntry(`${exact.content.content}x`))).toThrow(
      expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }),
    );
    // Published as an archive document, the entry body is smaller than the authored entry.
    expect(workshopAuthoringCanonicalDocumentByteLength(exact.content))
      .toBeLessThan(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES);
  });
});

it('rejects an oversized inline preset collection at the authoritative slice write guard', () => {
  const openingPresets = Object.fromEntries(Array.from({ length: 64 }, (_, index) => {
    const id = `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
    return [id, { displayName: `预设${index}`, scope: 'partial' as const, values: { opening: { kind: 'fixed' as const, text: '界'.repeat(16_000) } } }];
  }));
  const draft = { ...createBlankAuthoringDraft('预设集'), openingPresets, ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: Object.keys(openingPresets), scriptOrder: [] } };
  expect(() => requireWorkshopAuthoringChangedSliceSizes(draft, [{ kind: 'opening_presets', itemKey: '' }])).toThrow(expect.objectContaining({ code: 'AUTHORING_SECTION_TOO_LARGE' }));
});
