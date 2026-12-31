import { replacementOwnerVersion } from '@daoyuan/domain/mod-content/manifest';
import { describe, expect, it } from 'vitest';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopEntryPatchJson, WorkshopEntryPatchOperation } from '@daoyuan/domain/entry-patch';

import { replacementDefaultEnabled } from '@daoyuan/domain/entry-content/facts';
import { createBlankAuthoringDraft } from './blank-draft';
import { WorkshopAuthoringError } from './contracts';
import { createDraftEntry, createDraftEntryBodySchema, updateDraftEntryBodySchema } from './entry-mutations';
import {
  createDraftReplacement,
  draftReplacementEdits,
  evaluateDraftReplacement,
  updateDraftReplacement,
  withOriginalSlots,
  withReplacementDefaultEnabled,
} from './entry-replacements';
import type { ReplacementOriginal } from '@daoyuan/domain/submission/content';

const replacementId = 'entry_019f7920-0000-7000-8000-0000000000aa';
const assetId = 'asset_019f7920-0000-7000-8000-0000000000bb';
const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.character.baixue' } as const;
const publishedImage = { url: 'https://content.example/baixue.webp', theme: 'Default', tags: ['portrait'] };

/** A published Character the core owns, with one image at its published URL. */
function characterOriginal(): ReplacementOriginal {
  const { draft, entryId } = createDraftEntry(createBlankAuthoringDraft('Fixture'), { type: 'character', label: '白雪' }, {
    entryId: () => 'entry_019f7920-0000-7000-8000-000000000002',
    regexId: () => '550e8400-e29b-41d4-a716-446655440000',
  });
  const entry = draft.entries[entryId]! as { content: Record<string, unknown> };
  return { kind: 'character', ownerVersion: '5.6.0', content: { ...entry.content, images: [publishedImage] } as WorkshopEntryPatchJson };
}

function regexOriginal(): ReplacementOriginal {
  return {
    kind: 'regex', ownerVersion: '5.6.0',
    content: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      scriptName: 'Workshop slot 1',
      disabled: true,
      runOnEdit: false,
      findRegex: '/a/g',
      trimStrings: [],
      replaceString: 'b',
      placement: [2],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
      markdownOnly: false,
      promptOnly: false,
    },
  };
}

type EditableEntity = { displayName: string; worldbook: { comment: string; keys: string[] }; images: unknown[] };

function content(original: ReplacementOriginal) {
  return structuredClone(original.content) as unknown as EditableEntity;
}

function draftWithAsset() {
  return {
    ...createBlankAuthoringDraft('Fixture'),
    assets: {
      [assetId]: {
        label: 'Winter',
        path: 'assets/winter.webp',
        blobId: `sha256:${'a'.repeat(64)}`,
        source: {
          kind: 'draft_private',
          privateObjectId: '019f7920-0000-7000-8000-0000000000cc',
          blobId: `sha256:${'a'.repeat(64)}`,
        },
      },
    },
  } as ReturnType<typeof createBlankAuthoringDraft>;
}

function failureOf(run: () => unknown): WorkshopAuthoringError {
  try {
    run();
  } catch (error) {
    if (error instanceof WorkshopAuthoringError) return error;
    throw error;
  }
  throw new Error('Expected a WorkshopAuthoringError');
}

describe('evaluateDraftReplacement', () => {
  it('applies the patch to its own copy of the original', () => {
    const original = characterOriginal();
    const evaluated = evaluateDraftReplacement({
      original,
      patch: [{ op: 'replace', path: '/worldbook/content', value: '新的正文' }],
      assetIds: new Set(),
    });
    expect(evaluated).toMatchObject({ ok: true, content: { worldbook: { content: '新的正文' } } });
    expect((original.content as unknown as { worldbook: { content: string } }).worldbook.content).toBe('');
  });

  it.each([
    ['display name', '/displayName', '别名'],
    ['Worldbook comment', '/worldbook/comment', 'renamed'],
    ['Worldbook UID', '/worldbook/id', 99],
  ])('rejects a change to the locked %s', (_name, path, value) => {
    expect(evaluateDraftReplacement({
      original: characterOriginal(),
      patch: [{ op: 'replace', path, value }],
      assetIds: new Set(),
    })).toMatchObject({ ok: false, failure: { reason: 'identity-changed' } });
  });

  it('saves an incomplete number and image while editing a replacement', () => {
    const original = characterOriginal();
    const patch: WorkshopEntryPatchOperation[] = [
      { op: 'replace', path: '/worldbook/insertion_order', value: '' },
      { op: 'add', path: '/images/-', value: { assetId: null, theme: '', tags: [] } },
    ];
    const { draft, entryId } = createDraftReplacement(draftWithAsset(), {
      type: 'character', target: coreTarget, original, patch: [],
    }, { entryId: () => 'entry_019f7920-0000-7000-8000-000000000003' });
    expect(updateDraftReplacement(draft, entryId, { type: 'character', target: coreTarget, original, patch }).entries[entryId])
      .toMatchObject({ patch });
  });

  it('keeps the target images by published URL and takes new images from the Draft assets', () => {
    const original = characterOriginal();
    const added = { assetId, theme: 'Winter', tags: [] };
    expect(evaluateDraftReplacement({
      original,
      patch: [{ op: 'add', path: '/images/-', value: added }],
      assetIds: new Set([assetId]),
    })).toMatchObject({ ok: true, content: { images: [publishedImage, added] } });
    // Metadata can change without transferring ownership.
    expect(evaluateDraftReplacement({ original, patch: [{ op: 'remove', path: '/images/0' }], assetIds: new Set() }))
      .toMatchObject({ ok: true, content: { images: [] } });
    expect(evaluateDraftReplacement({
      original,
      patch: [{ op: 'replace', path: '/images/0/theme', value: 'Renamed' }],
      assetIds: new Set(),
    })).toMatchObject({ ok: true, content: { images: [{ ...publishedImage, theme: 'Renamed' }] } });
    expect(evaluateDraftReplacement({
      original,
      patch: [{ op: 'add', path: '/images/-', value: { url: 'https://elsewhere.example/x.webp', theme: 'X', tags: [] } }],
      assetIds: new Set(),
    })).toEqual({ ok: false, failure: { reason: 'image-provenance', pointer: '/images/1' } });
    expect(evaluateDraftReplacement({
      original,
      patch: [{ op: 'add', path: '/images/-', value: added }],
      assetIds: new Set(),
    })).toEqual({ ok: false, failure: { reason: 'asset-missing', pointer: '/images/1', assetId } });
  });

  it('rejects a failed operation and content its kind does not admit', () => {
    expect(evaluateDraftReplacement({
      original: characterOriginal(),
      patch: [{ op: 'test', path: '/worldbook/content', value: 'other' }],
      assetIds: new Set(),
    })).toMatchObject({ ok: false, failure: { reason: 'operation-failed', operationIndex: 0 } });
    expect(evaluateDraftReplacement({
      original: characterOriginal(),
      patch: [{ op: 'replace', path: '/worldbook/insertion_order', value: false }],
      assetIds: new Set(),
    })).toMatchObject({ ok: false, failure: { reason: 'content-invalid' } });
  });
});

describe('the replacement edited form', () => {
  it('generates a patch from the edited form and never from locked identity fields', () => {
    const original = characterOriginal();
    const edited = content(original);
    edited.displayName = '改名';
    edited.worldbook.comment = 'changed';
    edited.worldbook.keys = ['白雪', '雪'];
    edited.images = [...edited.images, { assetId, theme: 'Winter', tags: [] }];

    const patch = draftReplacementEdits(original, edited as unknown as WorkshopEntryPatchJson, false).patch!;

    // An appended image stays an append, so it survives a longer published list.
    expect(patch).toContainEqual({ op: 'add', path: '/images/-', value: { assetId, theme: 'Winter', tags: [] } });
    expect(patch.some(({ path }) => path === '/displayName' || path === '/worldbook/comment')).toBe(false);
    expect(evaluateDraftReplacement({ original, patch, assetIds: new Set([assetId]) }))
      .toMatchObject({ ok: true, content: { displayName: '白雪', worldbook: { keys: ['白雪', '雪'] } } });
  });

  it('reverts members to the original and removes those the original lacks', () => {
    const original = characterOriginal();
    const edited = content(original);
    edited.worldbook.keys = ['雪'];
    (edited.worldbook as Record<string, unknown>).extra = 1;

    const reverted = withOriginalSlots(original.content, edited as unknown as WorkshopEntryPatchJson, [
      ['worldbook', 'keys'],
      ['worldbook', 'extra'],
    ]);

    expect(reverted).toEqual(original.content);
    expect(draftReplacementEdits(original, reverted, false).patch).toEqual([]);
  });

  it('sets the effective default through the kind’s native switch', () => {
    const regex = regexOriginal();
    expect(replacementDefaultEnabled('regex', regex.content)).toBe(false);
    const enabled = withReplacementDefaultEnabled('regex', regex.content, true);
    expect(enabled).toMatchObject({ disabled: false });
    expect(draftReplacementEdits(regex, enabled, false).patch).toEqual([{ op: 'replace', path: '/disabled', value: false }]);

    const character = characterOriginal();
    expect(withReplacementDefaultEnabled('character', character.content, false))
      .toMatchObject({ worldbook: { enabled: false } });
    expect(withReplacementDefaultEnabled('character', character.content, true)).toBe(character.content);
  });

  it('reopens at the highest owner version the Draft dependency admits without silently substituting another version', () => {
    const versions = ['5.7.0', '5.6.1', '5.6.0', '5.5.7'];
    expect(replacementOwnerVersion(versions, '~5.6.0')).toBe('5.6.1');
    expect(replacementOwnerVersion(versions, '^9.0.0')).toBeNull();
    expect(replacementOwnerVersion(versions, undefined)).toBeNull();
    expect(replacementOwnerVersion([], '^5.6.0')).toBeNull();
  });
});

describe('replacement Draft mutations', () => {
  const identities = { entryId: () => replacementId };

  it('adds a replacement without an ordering slot, local ID or switch of its own', () => {
    const current = draftWithAsset();
    const { draft, entryId } = createDraftReplacement(current, {
      type: 'character',
      target: coreTarget,
      patch: [],
      original: characterOriginal(),
    }, identities);

    expect(entryId).toBe(replacementId);
    expect(draft.entries[entryId]).toEqual({ type: 'character', operation: 'replace', target: coreTarget, patch: [] });
    expect(draft.ordering).toEqual(current.ordering);
    expect(authoringDraftDataSchema.safeParse(draft).success).toBe(true);
  });

  it.each([
    ['create', createDraftEntryBodySchema],
    ['update', updateDraftEntryBodySchema],
  ] as const)('requires a replacement version and its exact owner on %s', (_action, schema) => {
    const data = {
      expectedRevision: 0, ownerVersion: '5.6.0',
      entry: { operation: 'replace', type: 'regex', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.slot' }, patch: [] },
    };
    for (const contentVersion of [4, 5]) {
      const command = { schemaVersion: 3, data: { ...data, contentVersion } };
      expect(schema.parse(command)).toEqual(command);
      expect(schema.safeParse({ ...command, data: { ...command.data, ownerVersion: undefined } }).success).toBe(false);
    }
    expect(schema.safeParse({ schemaVersion: 3, data: { ...data, contentVersion: 3 } }).success).toBe(false);
  });

  it('rejects a target of another kind and a patch that does not apply', () => {
    expect(failureOf(() => createDraftReplacement(draftWithAsset(), {
      type: 'worldbook', target: coreTarget, patch: [], original: characterOriginal(),
    }, identities))).toMatchObject({ code: 'REPLACEMENT_TARGET_INVALID' });
    expect(failureOf(() => createDraftReplacement(draftWithAsset(), {
      type: 'character', target: coreTarget, patch: [{ op: 'replace', path: '/displayName', value: 'X' }], original: characterOriginal(),
    }, identities))).toMatchObject({
      code: 'REPLACEMENT_PATCH_INVALID',
      check: { reason: 'replacement_identity_changed' },
    });
  });

  it('updates only the patch of the stored target', () => {
    const original = characterOriginal();
    const { draft } = createDraftReplacement(draftWithAsset(), { type: 'character', target: coreTarget, patch: [], original }, identities);
    const patch: WorkshopEntryPatchOperation[] = [{ op: 'add', path: '/images/-', value: { assetId, theme: 'Winter', tags: [] } }];

    const updated = updateDraftReplacement(draft, replacementId, { type: 'character', target: coreTarget, patch: [...patch], original });

    expect(updated.entries[replacementId]).toEqual({ type: 'character', operation: 'replace', target: coreTarget, patch });
    expect(updateDraftReplacement(updated, replacementId, { type: 'character', target: coreTarget, patch: [...patch], original })).toBe(updated);
    expect(failureOf(() => updateDraftReplacement(updated, replacementId, {
      type: 'character', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.character.other' }, patch: [], original,
    }))).toMatchObject({ code: 'REPLACEMENT_TARGET_INVALID' });
  });

  it('never turns an addition into a replacement', () => {
    const { draft, entryId } = createDraftEntry(createBlankAuthoringDraft('Fixture'), { type: 'worldbook', label: 'Lore' }, {
      entryId: () => 'entry_019f7920-0000-7000-8000-000000000003',
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(failureOf(() => updateDraftReplacement(draft, entryId, {
      type: 'character', target: coreTarget, patch: [], original: characterOriginal(),
    }))).toMatchObject({ code: 'ENTRY_CONVERSION_INVALID' });
  });
});
