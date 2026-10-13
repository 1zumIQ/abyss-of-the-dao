import {
  createBlankAuthoringDraft,
  createDraftEntry,
  type WorkshopAuthoringEditorReadModelV1,
  type WorkshopAuthoringEntryListV1,
  type WorkshopAuthoringEntryReadModelV1,
} from '@/modules/authoring/domain';

export function createEntryLayoutReadModels() {
  const draftId = '019f7920-0000-7000-8000-000000000001';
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
