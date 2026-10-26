import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  type WorkshopAuthoringEditorReadModelV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
} from '@daoyuan/editor/authoring/domain';

export type EntryLayoutFixtureMode = 'worldbook' | 'long-regex';

/**
 * One unwrapped regex line long enough to exceed the desktop entry editor.
 * E2E repeats these literals because its tsconfig resolves `@/*` for Wiki,
 * so it cannot import this Workshop module. The expression mirrors the
 * reported LingPlace pattern and relies on Annex B syntax, so it uses `g`
 * rather than `gu` flags.
 */
export const LONG_REGEX_SCRIPT_NAME = '玲月灵 · 地点';
export const LONG_REGEX_EXPRESSION = String.raw`/\[LingPlace\](?:(?=(?:(?!\[/?Ling[A-Za-z]+\])[\s\S])*?(?:^|\n)Name::[ \t]*([\s\S]*?)(?=[ \t]*)(?=:\r?\n[A-Za-z]+:)|(?=(?:(?!\[/?Ling[A-Za-z]+\])[\s\S])*?(?:^|\n)Name::))*).*$/g`;
export const LONG_REGEX_REPLACEMENT = String.raw`$1\n地点：玲月灵`;

function createRegexEntryReadModel(
  draftId: string,
  entryId: string,
): WorkshopAuthoringEntryReadModelV1 {
  const created = createDraftEntry(
    createBlankAuthoringDraft('条目布局检查'),
    { type: 'regex', label: LONG_REGEX_SCRIPT_NAME },
    { entryId: () => entryId, regexId: () => '550e8400-e29b-41d4-a716-446655440000' },
  );
  const entry = created.draft.entries[entryId];
  if (!entry || entry.type !== 'regex') throw new Error('Expected a regex entry');
  return {
    draftId,
    revision: 1,
    entryId,
    entry: {
      ...entry,
      content: {
        ...entry.content,
        findRegex: LONG_REGEX_EXPRESSION,
        replaceString: LONG_REGEX_REPLACEMENT,
        placement: [2],
      },
    },
  };
}

export function createEntryLayoutReadModels(mode: EntryLayoutFixtureMode = 'worldbook') {
  const draftId = '019f7920-0000-7000-8000-000000000001';
  if (mode === 'long-regex') {
    const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
    const model = createRegexEntryReadModel(draftId, entryId);
    if (model.entry.type !== 'regex') throw new Error('Expected a regex entry');
    const initialList: WorkshopAuthoringEntryListV1 = {
      draftId,
      revision: 1,
      entries: [{
        entryId,
        type: 'regex',
        localId: model.entry.content.id,
        label: LONG_REGEX_SCRIPT_NAME,
        order: 0,
      }],
    };
    const editor: WorkshopAuthoringEditorReadModelV1 = {
      package: {
        packageRecordId: '019f7920-0000-7000-8000-000000000100',
        packageId: 'mod:entry-layout',
        packageType: 'mod',
        slug: 'entry-layout',
        removedAt: null,
      },
      stage: 'draft',
      draft: { draftId, revision: 1, displayName: '条目布局检查', frozen: false, updatedAt: '2026-10-13T00:00:00Z' },
      contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: 1, assetCount: 0, styleCount: 0, hasReadme: false },
      baseRelease: null,
      latestRelease: null,
      validation: null,
      submission: null,
      rejection: null,
      publication: null,
      permissions: {
        canEdit: true,
        canValidate: true,
        canSubmit: false,
        canDeletePackage: true,
        canCreateRejectedRevision: false,
        canCreateNextVersion: false,
        canViewPrivateAssets: true,
      },
    };
    return { draftId, models: [model], initialList, editor };
  }
  const models = Array.from({ length: 36 }, (_, index): WorkshopAuthoringEntryReadModelV1 => {
    const entryId = `entry_019f7920-0000-7000-8000-${String(index + 2).padStart(12, '0')}`;
    const label = `条目 ${index + 1}`;
    const created = createDraftEntry(
      createBlankAuthoringDraft('条目布局检查'),
      { type: 'worldbook', label },
      { entryId: () => entryId, regexId: () => '550e8400-e29b-41d4-a716-446655440000' },
    );
    const entry = created.draft.entries[entryId];
    if (!entry || entry.type !== 'worldbook') throw new Error('Expected a worldbook entry');
    return {
      draftId,
      revision: 1,
      entryId,
      entry: {
        ...entry,
        content: {
          ...entry.content,
          worldbook: {
            ...entry.content.worldbook,
            content: Array.from({ length: 40 }, (_, line) => `第 ${line + 1} 行：这是用于检查长条目编辑页面的世界书内容。`).join('\n'),
          },
        },
      },
    };
  });
  const initialList: WorkshopAuthoringEntryListV1 = {
    draftId,
    revision: 1,
    entries: models.map((model, index) => ({
      entryId: model.entryId,
      type: 'worldbook',
      localId: index,
      label: `条目 ${index + 1}`,
      order: index,
    })),
  };
  const editor: WorkshopAuthoringEditorReadModelV1 = {
    package: {
      packageRecordId: '019f7920-0000-7000-8000-000000000100',
      packageId: 'mod:entry-layout',
      packageType: 'mod',
      slug: 'entry-layout',
      removedAt: null,
    },
    stage: 'draft',
    draft: { draftId, revision: 1, displayName: '条目布局检查', frozen: false, updatedAt: '2026-10-13T00:00:00Z' },
    contentSummary: { dependencyCount: 0, conflictCount: 0, entryCount: models.length, assetCount: 0, styleCount: 0, hasReadme: false },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true,
      canValidate: true,
      canSubmit: false,
      canDeletePackage: true,
      canCreateRejectedRevision: false,
      canCreateNextVersion: false,
      canViewPrivateAssets: true,
    },
  };

  return { draftId, models, initialList, editor };
}
