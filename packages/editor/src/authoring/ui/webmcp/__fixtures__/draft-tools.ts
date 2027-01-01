import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import { checkedExecute } from '@daoyuan/webmcp/testing/checked-results';

import {
  createDraftChangeTools,
  createDraftReadTools,
  createDraftSectionTools,
  createDraftToolRuntime,
  type CurrentDraftSectionBinding,
  type DraftToolAccess,
  type DraftToolRuntime,
  type WorkshopDraftToolApi,
} from '../workshop-draft-tools';

/** An editable first draft whose every action is permitted. */
export function draftEditor(
  overrides: Partial<WorkshopAuthoringEditorReadModelV1> = {},
): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: {
      packageRecordId: '01890f00-0000-7000-8000-000000000001',
      packageId: 'mod:test',
      packageType: 'mod',
      slug: 'test_mod',
      removedAt: null,
    },
    stage: 'draft',
    draft: {
      draftId: '01890f00-0000-7000-8000-000000000002',
      revision: 3,
      displayName: '测试作品',
      frozen: false,
      updatedAt: '2026-08-29T00:00:00+08:00',
    },
    contentSummary: {
      dependencyCount: 0,
      conflictCount: 0,
      entryCount: 1,
      assetCount: 0,
      styleCount: 0,
      hasReadme: false,
    },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true,
      canValidate: true,
      canSubmit: true,
      canDeletePackage: true,
      canCreateRejectedRevision: true,
      canCreateNextVersion: true,
      canViewPrivateAssets: true,
    },
    ...overrides,
  };
}

export type DraftToolsOptions = Partial<Omit<DraftToolRuntime, 'api' | 'draftId' | 'getEditor'>> & Readonly<{
  coordinator: DraftToolRuntime['coordinator'];
  api?: Partial<WorkshopDraftToolApi>;
  editor?: WorkshopAuthoringEditorReadModelV1;
  currentBinding?: CurrentDraftSectionBinding | null;
  scriptEditingEnabled?: DraftToolAccess['scriptEditingEnabled'];
}>;

/** Every tool the Draft page offers for `editor`. Each checks its results against its output schema. */
export function draftTools({
  editor = draftEditor(),
  currentBinding = null,
  scriptEditingEnabled = false,
  ...page
}: DraftToolsOptions): readonly WebMcpTool[] {
  const getCurrentBinding = page.getCurrentBinding ?? (() => currentBinding);
  const runtime = createDraftToolRuntime({
    getStructuralAnchor: () => getCurrentBinding()?.sectionId ?? null,
    invalidateCurrentBinding: () => undefined,
    applyReleaseCommand: () => undefined,
    ...page,
    getCurrentBinding,
    draftId: editor.draft.draftId,
    getEditor: () => editor,
  });
  const editing = !editor.draft.frozen;
  const { canEdit, canValidate, canSubmit } = editor.permissions;
  return [
    ...createDraftReadTools(runtime),
    ...(currentBinding ? createDraftSectionTools(runtime, currentBinding, editing) : []),
    ...createDraftChangeTools(runtime, {
      canEdit: editing && canEdit, canValidate: editing && canValidate, canSubmit: editing && canSubmit, scriptEditingEnabled,
    }),
  ].map((tool) => ({ ...tool, execute: checkedExecute(tool) }));
}
