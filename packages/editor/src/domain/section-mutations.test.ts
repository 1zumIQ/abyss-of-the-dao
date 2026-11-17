import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content/primitives';

import { createBlankAuthoringDraft } from './blank-draft';
import {
  createDraftStyle,
  deleteDraftStyle,
  reorderDraftStyles,
  updateDraftBasic,
  updateDraftBasicCommandSchemaV1,
  updateDraftOpeningPresets,
  updateDraftOpeningPresetsCommandSchemaV2,
  updateDraftReadme,
  updateDraftRelations,
  updateDraftRelationsCommandSchemaV1,
  updateDraftStyle,
} from './section-mutations';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const otherPresetId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const openingPresets = {
  [presetId]: {
    displayName: 'Snow',
    scope: 'partial' as const,
    values: { protagonist: { name: 'Snow' } },
  },
};

describe('Draft section mutation contracts', () => {
  it('strips additive V1 fields and rejects future command versions', () => {
    expect(updateDraftBasicCommandSchemaV1.parse({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        draftId,
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 'Snow',
        summary: 'Summary',
        tags: ['story', 'visual'],
        additiveDataField: true,
      },
    })).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 'Snow',
        summary: 'Summary',
        tags: ['story', 'visual'],
      },
    });
    expect(updateDraftBasicCommandSchemaV1.safeParse({
      schemaVersion: 2,
      data: {
        draftId,
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 'Snow',
        summary: 'Summary',
        tags: ['story'],
      },
    }).success).toBe(false);
  });

  it('updates basic information and README without exposing other Draft fields', () => {
    const basic = updateDraftBasic(createBlankAuthoringDraft('Old'), {
      version: 'work in progress',
      displayName: 'New',
      summary: 'Summary',
      tags: ['story', 'visual'],
    });
    const readme = updateDraftReadme(basic, '# README\n');

    expect(readme).toMatchObject({
      version: 'work in progress',
      displayName: 'New',
      summary: 'Summary',
      tags: ['story', 'visual'],
      readme: '# README\n',
      entries: {},
      assets: {},
    });
  });

  it('updates opening presets with the V2 command while preserving other Draft sections', () => {
    const command = {
      schemaVersion: 2,
      data: { draftId, expectedRevision: 3, openingPresets, openingPresetOrder: [presetId] },
    };
    const parsed = updateDraftOpeningPresetsCommandSchemaV2.parse({
      ...command,
      additiveEnvelopeField: true,
      data: { ...command.data, additiveDataField: true },
    });
    expect(parsed).toEqual(command);
    expect(updateDraftOpeningPresetsCommandSchemaV2.safeParse({
      ...command,
      schemaVersion: 3,
    }).success).toBe(false);

    const draft = createDraftStyle(
      updateDraftReadme(createBlankAuthoringDraft('Snow'), '# README\n'),
      'assets/theme.css',
      ':root { color: white; }',
    );
    expect(updateDraftOpeningPresets(draft, parsed.data)).toEqual({
      ...draft,
      openingPresets,
      ordering: { ...draft.ordering, openingPresetOrder: [presetId] },
    });
    expect(draft.openingPresets).toEqual({});
    expect(draft.ordering.openingPresetOrder).toEqual([]);
  });

  it.each([
    { openingPresetOrder: [] },
    { openingPresetOrder: [presetId, presetId] },
    { openingPresetOrder: [otherPresetId] },
    { openingPresetOrder: [presetId, otherPresetId] },
  ])('rejects a preset order that does not exactly cover the collection: $openingPresetOrder', ({ openingPresetOrder }) => {
    expect(updateDraftOpeningPresetsCommandSchemaV2.safeParse({
      schemaVersion: 2,
      data: { draftId, expectedRevision: 3, openingPresets, openingPresetOrder },
    }).success).toBe(false);
  });

  it('enforces the same 120-character title and summary contract on direct saves', () => {
    const command = (displayName: string, summary: string) => ({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        draftId,
        expectedRevision: 3,
        version: '1.1.0',
        displayName,
        summary,
        tags: ['story'],
        additiveDataField: true,
      },
    });

    expect(updateDraftBasicCommandSchemaV1.parse(command(
      't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
    ))).toEqual({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
        summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
        tags: ['story'],
      },
    });
    expect(updateDraftBasicCommandSchemaV1.safeParse(command(
      't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
      'Summary',
    )).success).toBe(false);
    expect(updateDraftBasicCommandSchemaV1.safeParse(command(
      'Title',
      's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
    )).success).toBe(false);
  });

  it('allows the first dependency and conflict keys to be added and removed', () => {
    const command = updateDraftRelationsCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        dependencies: { 'dlc:daoyuan.snow': '^1.0.0' },
        conflicts: { 'mod:pub_v1_0123456789abcdef0123456789abcdef.storm': '*' },
      },
    });
    const added = updateDraftRelations(createBlankAuthoringDraft('Snow'), command.data);
    expect(added.dependencies).toEqual({ 'dlc:daoyuan.snow': '^1.0.0' });
    expect(added.conflicts).toEqual({
      'mod:pub_v1_0123456789abcdef0123456789abcdef.storm': '*',
    });

    const removed = updateDraftRelations(added, { dependencies: {}, conflicts: {} });
    expect(removed.dependencies).toEqual({});
    expect(removed.conflicts).toEqual({});
  });

  it('creates, updates, deletes and reorders individual styles', () => {
    const firstPath = 'assets/theme.css';
    const secondPath = 'assets/mobile.css';
    const first = createDraftStyle(
      createBlankAuthoringDraft('Snow'),
      firstPath,
      ':root { color: white; }',
    );
    const second = createDraftStyle(first, secondPath, '@media (width < 40rem) {}');
    const reordered = reorderDraftStyles(second, [secondPath, firstPath]);
    const updated = updateDraftStyle(reordered, firstPath, ':root { color: blue; }');
    const deleted = deleteDraftStyle(updated, secondPath);

    expect(updated.styles[firstPath]).toBe(':root { color: blue; }');
    expect(deleted.styles).toEqual({ [firstPath]: ':root { color: blue; }' });
    expect(deleted.ordering.styleOrder).toEqual([firstPath]);
  });

  it('rejects style identity conflicts, missing styles and invalid orderings', () => {
    const path = 'assets/theme.css';
    const draft = createDraftStyle(createBlankAuthoringDraft('Snow'), path, 'a {}');

    expect(() => createDraftStyle(draft, path, 'b {}')).toThrow(
      expect.objectContaining({ code: 'STYLE_PATH_CONFLICT' }),
    );
    expect(() => updateDraftStyle(draft, 'assets/missing.css', 'b {}')).toThrow(
      expect.objectContaining({ code: 'STYLE_NOT_FOUND' }),
    );
    expect(() => deleteDraftStyle(draft, 'assets/missing.css')).toThrow(
      expect.objectContaining({ code: 'STYLE_NOT_FOUND' }),
    );
    expect(() => reorderDraftStyles(draft, [])).toThrow(
      expect.objectContaining({ code: 'STYLE_ORDER_INVALID' }),
    );
  });
});
