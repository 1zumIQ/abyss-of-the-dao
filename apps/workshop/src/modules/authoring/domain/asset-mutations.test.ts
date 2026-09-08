import { describe, expect, it } from 'vitest';

import {
  deleteDraftAsset,
  deleteDraftAssetCommandSchemaV1,
  deleteDraftCover,
  deleteDraftCoverCommandSchemaV1,
  deletedDraftAssetSchemaV1,
  renameDraftAssetCommandSchemaV1,
  renameDraftAsset,
  renamedDraftAssetSchemaV1,
} from './asset-mutations';
import { createBlankAuthoringDraft } from './blank-draft';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abd';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789abe';
const blobId = `sha256:${'a'.repeat(64)}`;

function draftWithAsset() {
  return {
    ...createBlankAuthoringDraft('Snow'),
    readme: '![Snow](./assets/snow.webp)\n',
    styles: { 'assets/theme.css': 'body { background: url("./snow.webp") }\n' },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [],
      regexOrder: [],
      styleOrder: ['assets/theme.css'],
    },
    assets: {
      [assetId]: {
        label: 'Snow',
        path: 'assets/snow.webp',
        blobId,
        source: { kind: 'draft_private' as const, privateObjectId, blobId },
      },
    },
  };
}

describe('Workshop Draft asset mutation contracts', () => {
  it('accepts a versioned canonical rename command and strips additions', () => {
    const command = {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/portraits/snow.webp',
      },
    };

    expect(renameDraftAssetCommandSchemaV1.parse(command)).toEqual(command);
    expect(renameDraftAssetCommandSchemaV1.safeParse({
      ...command,
      data: { ...command.data, path: '../snow.webp' },
    }).success).toBe(false);
    expect(renameDraftAssetCommandSchemaV1.parse({
      ...command,
      data: { ...command.data, privatePathname: 'private/secret.webp' },
    })).toEqual(command);
    expect(renameDraftAssetCommandSchemaV1.safeParse({
      ...command,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('keeps delete commands and mutation results versioned at input', () => {
    const command = {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 4 },
    };
    expect(deleteDraftAssetCommandSchemaV1.parse(command)).toEqual(command);
    expect(deleteDraftCoverCommandSchemaV1.parse(command)).toEqual(command);
    expect(deleteDraftAssetCommandSchemaV1.parse({
      ...command,
      data: { ...command.data, force: true },
    })).toEqual(command);

    expect(renamedDraftAssetSchemaV1.safeParse({
      draftId,
      assetId,
      path: 'assets/snow.webp',
      revision: 5,
      changed: true,
      payloadBytes: 512,
    }).success).toBe(true);
    expect(deletedDraftAssetSchemaV1.safeParse({
      draftId,
      assetId,
      revision: 5,
      changed: true,
      payloadBytes: 384,
    }).success).toBe(true);
  });

  it('renames only the requested path while retaining logical and byte identity', () => {
    const draft = draftWithAsset();
    const renamed = renameDraftAsset(
      draft,
      assetId,
      'assets/portraits/snow.webp',
      {
        sourcePath: 'assets/snow.webp',
        entryContents: {},
        readme: '![Snow](./assets/portraits/snow.webp)\n',
        styles: { 'assets/theme.css': 'body { background: url("./portraits/snow.webp") }\n' },
      },
    );

    expect(renamed.assets[assetId]).toEqual({
      ...draft.assets[assetId],
      path: 'assets/portraits/snow.webp',
    });
    expect(renamed.readme).toContain('portraits/snow.webp');
  });

  it('deletes the mapping and clears entity image references without deleting metadata or author text', () => {
    const draft = draftWithAsset();
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abf';
    const withCharacter = {
      ...draft,
      entries: {
        [entryId]: {
          type: 'character' as const,
          content: {
            displayName: 'Snow',
            images: [{
              assetId,
              theme: 'winter',
              tags: ['snow'],
              comment: 'Alt',
            }],
            worldbook: {
              id: 0,
              keys: [],
              secondary_keys: [],
              comment: 'Snow',
              content: '',
              constant: false,
              selective: false,
              insertion_order: 100,
              enabled: true,
              position: 'before_char' as const,
              use_regex: true as const,
              extensions: {
                position: 0,
                exclude_recursion: false,
                display_index: 0,
                probability: 100,
                useProbability: true,
                depth: 4,
                selectiveLogic: 0,
                outlet_name: '',
                group: '',
                group_override: false,
                group_weight: 100,
                prevent_recursion: false,
                delay_until_recursion: false,
                scan_depth: null,
                match_whole_words: null,
                use_group_scoring: false,
                case_sensitive: null,
                automation_id: '',
                role: 0,
                vectorized: false,
                sticky: null,
                cooldown: null,
                delay: null,
                match_persona_description: false,
                match_character_description: false,
                match_character_personality: false,
                match_character_depth_prompt: false,
                match_scenario: false,
                match_creator_notes: false,
                triggers: [],
                ignore_budget: false,
              },
            },
          },
        },
      },
      ordering: { ...draft.ordering, worldbookOrder: [entryId] },
    };
    const deleted = deleteDraftAsset(withCharacter, assetId, {
      sourcePath: 'assets/snow.webp',
      entryContents: { [entryId]: '' },
      readme: '![Snow](<>)\n',
      styles: { 'assets/theme.css': 'body { background: url("") }\n' },
    });

    expect(deleted.assets).toEqual({});
    expect(deleted.entries[entryId]).toMatchObject({
      content: {
        images: [{
          assetId: null,
          theme: 'winter',
          tags: ['snow'],
          comment: 'Alt',
        }],
      },
    });
    expect(deleted.readme).toContain('Snow');
    expect(deleted.styles['assets/theme.css']).toContain('background');
  });

  it('reserves cover rename and removal for the dedicated Basic Information mutation', () => {
    const ordinary = draftWithAsset();
    const cover = {
      ...ordinary,
      assets: {
        [assetId]: {
          ...ordinary.assets[assetId]!,
          path: 'assets/cover.webp',
        },
      },
    };

    expect(() => renameDraftAsset(
      cover,
      assetId,
      'assets/renamed.webp',
      {
        sourcePath: 'assets/cover.webp',
        entryContents: {},
        readme: cover.readme,
        styles: cover.styles,
      },
    )).toThrow('reserved cover path');
    expect(() => renameDraftAsset(
      ordinary,
      assetId,
      'assets/cover.webp',
      {
        sourcePath: 'assets/snow.webp',
        entryContents: {},
        readme: ordinary.readme,
        styles: ordinary.styles,
      },
    )).toThrow('reserved cover path');
    expect(() => deleteDraftAsset(cover, assetId, {
      sourcePath: 'assets/cover.webp',
      entryContents: {},
      readme: cover.readme,
      styles: cover.styles,
    })).toThrow('reserved cover path');
    expect(() => deleteDraftCover(ordinary, assetId, {
      sourcePath: 'assets/snow.webp',
      entryContents: {},
      readme: ordinary.readme,
      styles: ordinary.styles,
    })).toThrow('only remove the reserved cover path');

    expect(deleteDraftCover(cover, assetId, {
      sourcePath: 'assets/cover.webp',
      entryContents: {},
      readme: '![Snow](<>)\n',
      styles: { 'assets/theme.css': 'body { background: url("") }\n' },
    })).toMatchObject({
      assets: {},
      readme: '![Snow](<>)\n',
      styles: { 'assets/theme.css': 'body { background: url("") }\n' },
    });
  });
});
