import { describe, expect, it } from 'vitest';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV1,
} from '@/modules/content/domain';

import {
  projectRejectedSubmissionToAuthoringDraft,
  projectSubmissionContentToAuthoringDraft,
} from './rejected-revision';

const WORLD_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
const CHARACTER_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789ab2';
const REGEX_ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789ab3';
const PORTRAIT_ASSET_ID = 'asset_01890d57-02d8-7cc1-98a1-123456789ab4';
const VARIANT_ASSET_ID = 'asset_01890d57-02d8-7cc1-98a1-123456789ab5';
const UNUSED_ASSET_ID = 'asset_01890d57-02d8-7cc1-98a1-123456789ab6';
const PRIVATE_OBJECT_ID = '01890d57-02d8-7cc1-98a1-123456789ab7';
const RELEASE_ID = '01890d57-02d8-7cc1-98a1-123456789ab8';
const PORTRAIT_SHA = 'a'.repeat(64);
const VARIANT_SHA = 'b'.repeat(64);

function worldbook(id: number) {
  return {
    id,
    keys: ['snow'],
    secondary_keys: ['winter'],
    comment: `Worldbook ${id}`,
    content: 'A quiet field of snow.',
    constant: false,
    selective: true,
    insertion_order: 321,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: true,
      display_index: 7,
      probability: 83,
      useProbability: true,
      depth: 9,
      selectiveLogic: 2,
      outlet_name: 'field',
      group: 'weather',
      group_override: true,
      group_weight: 250,
      prevent_recursion: true,
      delay_until_recursion: 3,
      scan_depth: 12,
      match_whole_words: true,
      use_group_scoring: true,
      case_sensitive: false,
      automation_id: 'snow-automation',
      role: 2,
      vectorized: true,
      sticky: 4,
      cooldown: 5,
      delay: 6,
      match_persona_description: true,
      match_character_description: true,
      match_character_personality: true,
      match_character_depth_prompt: true,
      match_scenario: true,
      match_creator_notes: true,
      triggers: ['continue', 'swipe'] as const,
      ignore_budget: true,
    },
  };
}

function frozenAssetSource(
  kind: 'draft_private' | 'inherited_release',
  assetId: string,
  sha256: string,
) {
  const metadata = {
    environment: 'preview' as const,
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp' as const,
    width: 640,
    height: 960,
    byteLength: 12_345,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
  return kind === 'draft_private'
    ? { kind, privateObjectId: PRIVATE_OBJECT_ID, ...metadata }
    : { kind, releaseId: RELEASE_ID, assetId, ...metadata };
}

function createSubmissionEnvelope() {
  const publisherId = `pub_v1_${'c'.repeat(32)}`;
  return {
    schemaVersion: 1,
    data: {
      package: {
        type: 'mod',
        id: `mod:${publisherId}.snow`,
        name: `${publisherId}.snow`,
        version: '2.3.4',
        displayName: 'Snow Workshop',
        publisherId,
      },
      summary: 'A reviewed snow package.',
      tags: ['story', 'character'],
      dependencies: {
        'daoyuan.core': '^5.2.0',
        'dlc:daoyuan.weather': '~1.4.0',
      },
      conflicts: { 'mod:legacy.snow': '<2.0.0' },
      entries: {
        [WORLD_ENTRY_ID]: {
          type: 'worldbook',
          content: {
            displayName: 'Snow Field',
            worldbook: worldbook(11),
            images: [{
              assetId: PORTRAIT_ASSET_ID,
              theme: 'default',
              tags: ['snow'],
              comment: 'Snow field',
            }],
          },
        },
        [CHARACTER_ENTRY_ID]: {
          type: 'character',
          content: {
            displayName: 'Snow Guide',
            worldbook: worldbook(12),
            images: [{
              assetId: VARIANT_ASSET_ID,
              theme: 'aurora',
              tags: ['night'],
              comment: 'Aurora',
            }],
          },
        },
        [REGEX_ENTRY_ID]: {
          type: 'regex',
          content: {
            id: '123e4567-e89b-42d3-a456-426614174000',
            scriptName: 'Normalize snow',
            disabled: false,
            runOnEdit: true,
            findRegex: '\\bsnow\\b',
            trimStrings: [' '],
            replaceString: 'snowfall',
            placement: [1, 3, 6],
            substituteRegex: 2,
            minDepth: -1,
            maxDepth: 50,
            markdownOnly: false,
            promptOnly: true,
          },
        },
      },
      ordering: {
        worldbookOrder: [CHARACTER_ENTRY_ID, WORLD_ENTRY_ID],
        regexOrder: [REGEX_ENTRY_ID],
        styleOrder: ['assets/theme.css', 'assets/portrait.css'],
      },
      readme: '# Snow\n\n![Aurora](./assets/aurora.webp)\n',
      styles: {
        'assets/theme.css': '.snow { background: url("./portrait.webp"); }',
        'assets/portrait.css': '.portrait { opacity: 0.9; }',
      },
      assets: {
        [PORTRAIT_ASSET_ID]: {
          label: 'Portrait',
          path: 'assets/portrait.webp',
          blobId: `sha256:${PORTRAIT_SHA}`,
          source: frozenAssetSource('draft_private', PORTRAIT_ASSET_ID, PORTRAIT_SHA),
        },
        [VARIANT_ASSET_ID]: {
          label: 'Aurora',
          path: 'assets/aurora.webp',
          blobId: `sha256:${VARIANT_SHA}`,
          source: frozenAssetSource('inherited_release', VARIANT_ASSET_ID, VARIANT_SHA),
        },
      },
    },
  };
}

function deepFreeze(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(deepFreeze);
}

describe('rejected submission revision projection', () => {
  it('restores all three entry types, ordering, and authoring metadata', () => {
    const submission = createSubmissionEnvelope();
    const draft = projectRejectedSubmissionToAuthoringDraft(submission);

    expect(draft).toMatchObject({
      version: '2.3.4',
      displayName: 'Snow Workshop',
      summary: 'A reviewed snow package.',
      tags: ['story', 'character'],
      dependencies: submission.data.dependencies,
      conflicts: submission.data.conflicts,
      ordering: submission.data.ordering,
      readme: submission.data.readme,
      styles: submission.data.styles,
    });
    expect(draft.entries[WORLD_ENTRY_ID]).toEqual(submission.data.entries[WORLD_ENTRY_ID]);
    expect(draft.entries[REGEX_ENTRY_ID]).toEqual(submission.data.entries[REGEX_ENTRY_ID]);
    expect(draft.entries[CHARACTER_ENTRY_ID]).toEqual(
      submission.data.entries[CHARACTER_ENTRY_ID],
    );
  });

  it('keeps only reviewed assets and narrows frozen evidence to Draft source identities', () => {
    const draft = projectRejectedSubmissionToAuthoringDraft(createSubmissionEnvelope());

    expect(Object.keys(draft.assets)).toEqual([PORTRAIT_ASSET_ID, VARIANT_ASSET_ID]);
    expect(draft.assets).not.toHaveProperty(UNUSED_ASSET_ID);
    expect(draft.assets[PORTRAIT_ASSET_ID]).toEqual({
      label: 'Portrait',
      path: 'assets/portrait.webp',
      blobId: `sha256:${PORTRAIT_SHA}`,
      source: {
        kind: 'draft_private',
        privateObjectId: PRIVATE_OBJECT_ID,
        blobId: `sha256:${PORTRAIT_SHA}`,
      },
    });
    expect(draft.assets[VARIANT_ASSET_ID]?.source).toEqual({
      kind: 'inherited_release',
      releaseId: RELEASE_ID,
      assetId: VARIANT_ASSET_ID,
      blobId: `sha256:${VARIANT_SHA}`,
    });
  });

  it('accepts normalized numeric submission fields as current Draft inputs', () => {
    const draft = projectRejectedSubmissionToAuthoringDraft(createSubmissionEnvelope());
    const world = draft.entries[WORLD_ENTRY_ID];
    const regex = draft.entries[REGEX_ENTRY_ID];

    if (world?.type !== 'worldbook' || regex?.type !== 'regex') {
      throw new Error('Expected the projected entry discriminants to remain stable');
    }
    expect(world.content.worldbook.insertion_order).toBe(321);
    expect(world.content.worldbook.extensions.delay_until_recursion).toBe(3);
    expect(regex.content.substituteRegex).toBe(2);
    expect(regex.content.minDepth).toBe(-1);
    expect(regex.content.maxDepth).toBe(50);
    expect(authoringDraftDataSchemaV1.safeParse(draft).success).toBe(true);
  });

  it('round-trips through the versioned Draft codec without mutating its input', () => {
    const submission = createSubmissionEnvelope();
    deepFreeze(submission);
    const before = JSON.stringify(submission);

    const draft = projectRejectedSubmissionToAuthoringDraft(submission);
    const decoded = authoringDraftCodec.decode(authoringDraftCodec.encode(draft));

    expect(decoded.data).toEqual(draft);
    expect(JSON.stringify(submission)).toBe(before);
    expect(draft.entries).not.toBe(submission.data.entries);
    expect(draft.assets).not.toBe(submission.data.assets);
  });

  it('uses the same immutable-content projection for release-derived Drafts', () => {
    const submission = createSubmissionEnvelope();

    expect(projectSubmissionContentToAuthoringDraft(submission)).toEqual(
      projectRejectedSubmissionToAuthoringDraft(submission),
    );
  });

  it('fails closed for unknown versions, additive fields, and invalid Draft relations', () => {
    const futureVersion = structuredClone(createSubmissionEnvelope());
    futureVersion.schemaVersion = 2;
    expect(() => projectRejectedSubmissionToAuthoringDraft(futureVersion)).toThrow();

    const additive = structuredClone(createSubmissionEnvelope());
    Object.assign(additive.data.assets[PORTRAIT_ASSET_ID].source, { signedUrl: 'https://x.test' });
    expect(() => projectRejectedSubmissionToAuthoringDraft(additive)).toThrow();

    const invalidRelation = structuredClone(createSubmissionEnvelope());
    const inheritedSource = invalidRelation.data.assets[VARIANT_ASSET_ID].source;
    if (inheritedSource.kind !== 'inherited_release') {
      throw new Error('Expected inherited release test data');
    }
    inheritedSource.assetId = PORTRAIT_ASSET_ID;
    expect(() => projectRejectedSubmissionToAuthoringDraft(invalidRelation)).toThrow();
  });
});
