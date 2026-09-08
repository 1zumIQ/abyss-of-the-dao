import { describe, expect, it, vi } from 'vitest';

import {
  workshopAuthoringBasicValueSchemaV1,
  type WorkshopAuthoringBasicValueV1,
  type WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain';
import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';

import {
  DraftMutationCoordinator,
  type DraftSectionAdapter,
} from '../state/draft-mutation-coordinator';
import {
  createWorkshopDraftTools,
  type CurrentDraftSectionBinding,
  type WorkshopDraftToolApi,
} from './workshop-draft-tools';

type BasicValue = WorkshopAuthoringBasicValueV1;

const basicValueSchema = workshopAuthoringBasicValueSchemaV1;

function editor(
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

function registeredBasicCoordinator(
  adapter: DraftSectionAdapter<BasicValue>,
): DraftMutationCoordinator {
  const coordinator = new DraftMutationCoordinator({
    draftId: editor().draft.draftId,
    revision: 3,
  });
  coordinator.register('basic', {
    revision: 3,
    value: {
      version: '1.0.0',
      displayName: '原始标题',
      summary: '原始简介',
      tags: ['story'],
    },
  }, adapter);
  return coordinator;
}

function binding(
  coordinator: DraftMutationCoordinator,
  isCurrent: () => boolean,
): CurrentDraftSectionBinding<BasicValue> {
  return {
    token: 'binding-1',
    sectionId: 'basic',
    target: { kind: 'basic', label: '基本信息' },
    valueSchema: basicValueSchema,
    editable: true,
    isCurrent,
  };
}

function tool(
  tools: ReturnType<typeof createWorkshopDraftTools>,
  name: string,
) {
  const found = tools.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Missing tool: ${name}`);
  return found;
}

const invocation = () => ({ signal: new AbortController().signal });

function coordinatorWithMountedSection(
  sectionId: string,
  value: unknown,
  reloadedValue: unknown = value,
) {
  const coordinator = new DraftMutationCoordinator({
    draftId: editor().draft.draftId,
    revision: 3,
  });
  const load = vi.fn(async () => ({ revision: 4, value: reloadedValue }));
  coordinator.register(sectionId, { revision: 3, value }, {
    load,
    save: async (_next, revision) => ({ revision, changed: false }),
  });
  return { coordinator, load };
}

describe('createWorkshopDraftTools', () => {
  it('advertises the complete Draft surface without package deletion or escape hatches', () => {
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 3, value: {
        version: '1.0.0', displayName: '原始标题', summary: '原始简介', tags: ['story'],
      } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    let active = true;
    const current = binding(coordinator, () => active);

    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: current,
      getCurrentBinding: () => active ? current : null,
      invalidateCurrentBinding: () => { active = false; },
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
    });

    expect(tools.map(({ name }) => name)).toEqual([
      'daoyuan.workshop.read_authoring_guide',
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.read_current_section',
      'daoyuan.workshop.update_current_section',
      'daoyuan.workshop.search_registry_targets',
      'daoyuan.workshop.manage_dependencies',
      'daoyuan.workshop.manage_opening_presets',
      'daoyuan.workshop.manage_entries',
      'daoyuan.workshop.manage_assets',
      'daoyuan.workshop.validate_draft',
      'daoyuan.workshop.submit_draft',
      'daoyuan.wiki.search',
      'daoyuan.wiki.read',
    ]);
    expect(tools.some(({ name }) => (
      name.includes('package')
      || name.includes('delete_draft')
      || name.includes('request')
      || name.includes('fetch')
    ))).toBe(false);
    const inputContracts = JSON.stringify(tools.map(({ inputSchema }) => inputSchema));
    for (const forbiddenInput of ['draftId', 'sectionId', 'apiUrl', 'jsonPatch']) {
      expect(inputContracts).not.toContain(`"${forbiddenInput}"`);
    }

    for (const readOnlyName of [
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.read_current_section',
      'daoyuan.workshop.search_registry_targets',
      'daoyuan.wiki.search',
      'daoyuan.wiki.read',
    ]) {
      expect(tool(tools, readOnlyName).annotations).toMatchObject({
        readOnlyHint: true,
        untrustedContentHint: true,
      });
    }
    expect(tool(tools, 'daoyuan.workshop.manage_assets').annotations).toMatchObject({
      readOnlyHint: false,
    });
  });

  it('scopes mutation discoverability to the owning Draft permissions', () => {
    const createNames = (
      permissions: WorkshopAuthoringEditorReadModelV1['permissions'],
      editable: boolean,
    ) => {
      const coordinator = registeredBasicCoordinator({
        load: async () => ({ revision: 3, value: {
          version: '1.0.0', displayName: '原始标题', summary: '原始简介', tags: ['story'],
        } }),
        save: async (_value, revision) => ({ revision, changed: false }),
      });
      const current = { ...binding(coordinator, () => true), editable };
      return createWorkshopDraftTools({
        coordinator,
        editor: editor({ permissions }),
        currentBinding: current,
        getCurrentBinding: () => current,
        invalidateCurrentBinding: vi.fn(),
        mutationToolsEnabled: true,
        onSubmitted: vi.fn(),
      }).map(({ name }) => name);
    };
    const allPermissions = editor().permissions;

    const readOnlyAuthor = createNames({
      ...allPermissions,
      canEdit: false,
    }, false);
    for (const mutationName of [
      'daoyuan.workshop.update_current_section',
      'daoyuan.workshop.manage_entries',
      'daoyuan.workshop.manage_opening_presets',
      'daoyuan.workshop.manage_assets',
    ]) {
      expect(readOnlyAuthor).not.toContain(mutationName);
    }
    expect(readOnlyAuthor).toEqual(expect.arrayContaining([
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.read_current_section',
      'daoyuan.wiki.search',
      'daoyuan.wiki.read',
    ]));

    expect(createNames({
      ...allPermissions,
      canValidate: false,
    }, true)).not.toContain('daoyuan.workshop.validate_draft');
    expect(createNames({
      ...allPermissions,
      canSubmit: false,
    }, true)).not.toContain('daoyuan.workshop.submit_draft');
  });

  it('reads unsaved local input and immediately persists a generation-bound replacement', async () => {
    const save = vi.fn(async (_value: BasicValue, revision: number) => ({
      revision: revision + 1,
      changed: true,
    }));
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 4, value: {
        version: '1.0.0', displayName: 'Agent 标题', summary: 'Agent 简介', tags: ['story'],
      } }),
      save,
    });
    let active = true;
    const current = binding(coordinator, () => active);
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: current,
      getCurrentBinding: () => active ? current : null,
      invalidateCurrentBinding: () => { active = false; },
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
    });

    coordinator.update('basic', {
      version: '1.0.0',
      displayName: '尚未自动保存',
      summary: '本地输入',
      tags: ['story'],
    });
    const read = await tool(
      tools,
      'daoyuan.workshop.read_current_section',
    ).execute({}, invocation());

    expect(read).toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        bindingToken: 'binding-1',
        target: { kind: 'basic', label: '基本信息' },
        revision: 3,
        generation: 1,
        savedGeneration: 0,
        value: { displayName: '尚未自动保存' },
      },
    });

    const stale = await tool(
      tools,
      'daoyuan.workshop.update_current_section',
    ).execute({
      bindingToken: 'binding-1',
      expectedGeneration: 0,
      expectedRevision: 3,
      value: {
        version: '1.0.0',
        displayName: '不应写入',
        summary: '不应写入',
        tags: ['story'],
      },
    }, invocation());
    expect(stale).toMatchObject({
      schemaVersion: 1,
      ok: false,
      error: { code: 'CURRENT_SECTION_CHANGED' },
    });
    expect(save).not.toHaveBeenCalled();

    await expect(tool(
      tools,
      'daoyuan.workshop.update_current_section',
    ).execute({
      bindingToken: 'binding-1',
      draftId: editor().draft.draftId,
      expectedGeneration: 1,
      expectedRevision: 3,
      value: {
        version: '1.0.0',
        displayName: '不应接受越界身份',
        summary: '不应写入',
        tags: ['story'],
      },
    }, invocation())).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();

    const updated = await tool(
      tools,
      'daoyuan.workshop.update_current_section',
    ).execute({
      bindingToken: 'binding-1',
      expectedGeneration: 1,
      expectedRevision: 3,
      value: {
        version: '1.0.0',
        displayName: 'Agent 标题',
        summary: 'Agent 简介',
        tags: ['story', 'utility'],
      },
    }, invocation());

    expect(updated).toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        revision: 4,
        generation: 2,
        savedGeneration: 2,
        saveState: 'clean',
      },
    });
    expect(save).toHaveBeenCalledWith({
      version: '1.0.0',
      displayName: 'Agent 标题',
      summary: 'Agent 简介',
      tags: ['story', 'utility'],
    }, 3);
  });

  it('keeps the draft unchanged when the host cancels before a replacement', async () => {
    const save = vi.fn(async (_value: BasicValue, revision: number) => ({ revision, changed: false }));
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 3, value: {
        version: '1.0.0', displayName: '原始标题', summary: '原始简介', tags: ['story'],
      } }),
      save,
    });
    const current = binding(coordinator, () => true);
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: current,
      getCurrentBinding: () => current,
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
    });
    const controller = new AbortController();
    controller.abort();

    await expect(tool(tools, 'daoyuan.workshop.update_current_section').execute({
      bindingToken: current.token,
      expectedGeneration: 0,
      expectedRevision: 3,
      value: {
        version: '1.0.0', displayName: '已取消的更新', summary: '不应保存', tags: ['story'],
      },
    }, { signal: controller.signal })).resolves.toMatchObject({
      ok: false,
      error: { code: 'INVOCATION_ABORTED' },
    });
    expect(save).not.toHaveBeenCalled();
    await expect(tool(tools, 'daoyuan.workshop.read_current_section').execute({}))
      .resolves.toMatchObject({
        ok: true,
        data: { revision: 3, generation: 0, value: { displayName: '原始标题' } },
      });
  });

  it('does not submit and freeze older bytes after an Agent replacement save fails', async () => {
    const saveError = new Error('保存被拒绝');
    const reportError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = vi.fn(async () => {
      throw saveError;
    });
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 3, value: {
        version: '1.0.0', displayName: '原始标题', summary: '原始简介', tags: ['story'],
      } }),
      save,
    });
    const current = binding(coordinator, () => true);
    const submitDraft = vi.fn<WorkshopDraftToolApi['submitDraft']>(async () => ({
      outcome: 'submitted',
      submission: {
        submissionId: '01890f00-0000-7000-8000-000000000003',
        version: '1.0.0',
        workItemStatus: 'awaiting_review',
        submittedAt: '2026-08-29T00:01:00+08:00',
        changed: true,
      },
      validation: {
        purpose: 'submission_evidence',
        validationRunId: '01890f00-0000-7000-8000-000000000004',
        revision: 4,
        rulesetVersion: 'rules-v1',
        matchesDraftRevision: true,
        staleReasons: [],
        isStale: false,
        status: 'completed',
        summary: {
          errorCount: 0,
          warningCount: 0,
          infoCount: 0,
          gate: 'passed',
        },
        canSubmit: false,
      },
    }));
    const onSubmitted = vi.fn();
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: current,
      getCurrentBinding: () => current,
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted,
      api: { submitDraft },
    });

    const result = await tool(tools, 'daoyuan.workshop.update_current_section').execute({
      bindingToken: current.token,
      expectedGeneration: 0,
      expectedRevision: 3,
      value: {
        version: '1.0.0',
        displayName: '未保存的 Agent 标题',
        summary: '不能被提交绕过',
        tags: ['story'],
      },
    }, invocation());
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'DRAFT_OPERATION_FAILED' },
    });
    expect(JSON.stringify(result)).not.toContain(saveError.message);
    expect(reportError).toHaveBeenCalledWith(expect.any(String), saveError);
    reportError.mockRestore();

    await expect(tool(tools, 'daoyuan.workshop.submit_draft').execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({
      ok: false,
      error: { code: 'DRAFT_SAVE_PENDING' },
    });
    expect(save).toHaveBeenCalledOnce();
    expect(submitDraft).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot().revision).toBe(3);
  });

  it('reads one validation run through its owning identity schema', async () => {
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 3, value: {
        version: '1.0.0', displayName: '标题', summary: '简介', tags: ['story'],
      } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const validationRunId = '01890f00-0000-7000-8000-000000000004';
    const currentEditor = editor({
      validation: {
        purpose: 'draft_gate',
        validationRunId,
        revision: 3,
        rulesetVersion: 'rules-v1',
        matchesDraftRevision: true,
        staleReasons: [],
        isStale: false,
        queuedAt: '2026-08-29T00:00:30+08:00',
        status: 'queued',
        canSubmit: false,
      },
    });
    const getEditorShell = vi.fn<WorkshopDraftToolApi['getEditorShell']>(
      async () => currentEditor,
    );
    const getValidationRun = vi.fn<WorkshopDraftToolApi['getValidationRun']>(async () => ({
      purpose: 'draft_gate',
      validationRunId,
      revision: 3,
      rulesetVersion: 'rules-v1',
      matchesDraftRevision: true,
      staleReasons: [],
      isStale: false,
      status: 'queued',
      canSubmit: false,
    }));
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: currentEditor,
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'basic',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { getEditorShell, getValidationRun },
    });

    await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute({
      view: 'validation_run',
      validationRunId: 'not-a-validation-run',
    }, invocation())).rejects.toThrow();
    expect(getEditorShell).not.toHaveBeenCalled();
    expect(getValidationRun).not.toHaveBeenCalled();

    await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute({
      view: 'validation_run',
      validationRunId: '01890f00-0000-7000-8000-000000000006',
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: false,
      error: { code: 'NOT_CURRENT_VALIDATION_RUN' },
    });
    expect(getEditorShell).toHaveBeenCalledOnce();
    expect(getValidationRun).not.toHaveBeenCalled();

    await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute({
      view: 'validation_run',
      validationRunId,
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        view: 'validation_run',
        revision: 3,
        validation: { validationRunId, status: 'queued' },
      },
    });
    expect(getEditorShell).toHaveBeenCalledTimes(2);
    expect(getValidationRun).toHaveBeenCalledWith(validationRunId);
  });

  it('reads editor context through an interaction-only host without exposing private identities', async () => {
    const coordinator = registeredBasicCoordinator({
      load: async () => ({ revision: 3, value: {
        version: '1.0.0', displayName: '标题', summary: '简介', tags: ['story'],
      } }),
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const currentEditor = editor();
    const getEditorShell = vi.fn<WorkshopDraftToolApi['getEditorShell']>(
      async () => currentEditor,
    );
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: currentEditor,
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'basic',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { getEditorShell },
    });

    const result = await tool(tools, 'daoyuan.workshop.inspect_draft').execute({
      view: 'editor',
    }, { requestUserInteraction: async () => undefined });
    expect(result).toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        draft: { revision: 3, frozen: false },
        package: { packageId: 'mod:test', packageType: 'mod', slug: 'test_mod' },
        permissions: {
          canEdit: true,
          canValidate: true,
          canSubmit: true,
          canViewPrivateAssets: true,
        },
      },
    });
    const data = (result as { data: Record<string, unknown> }).data;
    expect(data.draft).not.toHaveProperty('draftId');
    expect(data.package).not.toHaveProperty('packageRecordId');
    expect(data.permissions).not.toHaveProperty('canDeletePackage');
    expect(data.permissions).not.toHaveProperty('canCreateNextVersion');
    expect(data.permissions).not.toHaveProperty('canCreateRejectedRevision');
  });

  it.each([
    {
      view: 'editor',
      input: { view: 'editor' },
      apiName: 'getEditorShell',
      apiResult: editor(),
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'basic',
      input: { view: 'basic' },
      apiName: 'getBasicSection',
      apiResult: {
        draftId: editor().draft.draftId,
        revision: 3,
        version: '1.0.0',
        displayName: '基本信息',
        summary: '简介',
        tags: ['story'],
        updatedAt: '2026-08-29T00:00:00+08:00',
      },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'relations',
      input: { view: 'relations' },
      apiName: 'getRelationsSection',
      apiResult: {
        draftId: editor().draft.draftId,
        revision: 3,
        dependencies: [],
        conflicts: [],
      },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'readme',
      input: { view: 'readme' },
      apiName: 'getReadmeSection',
      apiResult: {
        draftId: editor().draft.draftId,
        revision: 3,
        readme: null,
        byteLength: 0,
      },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'entries',
      input: { view: 'entries' },
      apiName: 'getEntryList',
      apiResult: { draftId: editor().draft.draftId, revision: 3, entries: [] },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'entry',
      input: {
        view: 'entry',
        entryId: 'entry_01890f00-0000-7000-8000-000000000003',
      },
      apiName: 'getEntry',
      apiResult: {
        draftId: editor().draft.draftId,
        revision: 3,
        entryId: 'entry_01890f00-0000-7000-8000-000000000003',
        entry: { type: 'worldbook', localId: 'lore' },
      },
      expectedArgs: [
        editor().draft.draftId,
        'entry_01890f00-0000-7000-8000-000000000003',
      ],
    },
    {
      view: 'styles',
      input: { view: 'styles' },
      apiName: 'getStyleList',
      apiResult: { draftId: editor().draft.draftId, revision: 3, styles: [] },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'style',
      input: { view: 'style', path: 'assets/theme.css' },
      apiName: 'getStyle',
      apiResult: {
        draftId: editor().draft.draftId,
        revision: 3,
        path: 'assets/theme.css',
        content: ':root {}',
        byteLength: 8,
      },
      expectedArgs: [editor().draft.draftId, 'assets/theme.css'],
    },
    {
      view: 'assets',
      input: { view: 'assets' },
      apiName: 'getAssets',
      apiResult: { draftId: editor().draft.draftId, revision: 3, assets: [] },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'diff',
      input: { view: 'diff' },
      apiName: 'getDraftDiff',
      apiResult: { revision: 3, diff: { changed: true } },
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'validation',
      input: { view: 'validation' },
      apiName: 'getEditorShell',
      apiResult: editor(),
      expectedArgs: [editor().draft.draftId],
    },
    {
      view: 'validation_findings',
      input: { view: 'validation_findings' },
      apiName: 'getValidationFindings',
      apiResult: {
        validationRunId: '01890f00-0000-7000-8000-000000000004',
        findings: [],
        total: 0,
        nextOffset: null,
      },
      expectedArgs: [editor().draft.draftId, 0],
    },
    {
      view: 'submission',
      input: { view: 'submission' },
      apiName: 'getEditorShell',
      apiResult: editor(),
      expectedArgs: [editor().draft.draftId],
    },
  ] as const)(
    'routes inspect_draft view $view through its owning read API',
    async ({ view, input, apiName, apiResult, expectedArgs }) => {
      const coordinator = new DraftMutationCoordinator({
        draftId: editor().draft.draftId,
        revision: 3,
      });
      const read = vi.fn(async () => apiResult);
      const tools = createWorkshopDraftTools({
        coordinator,
        editor: editor(),
        currentBinding: null,
        getCurrentBinding: () => null,
        getStructuralAnchor: () => null,
        invalidateCurrentBinding: vi.fn(),
        mutationToolsEnabled: true,
        onSubmitted: vi.fn(),
        api: { [apiName]: read } as Partial<WorkshopDraftToolApi>,
      });

      await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute(
        input,
        invocation(),
      )).resolves.toMatchObject({
        schemaVersion: 1,
        ok: true,
        data: { view },
      });
      expect(read).toHaveBeenCalledWith(...expectedArgs);
    },
  );

  it('preserves current tags when inspecting Basic Information from the server', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => null,
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: {
        getBasicSection: async () => ({
          draftId: editor().draft.draftId,
          revision: 3,
          version: '1.0.0',
          displayName: '基本信息',
          summary: '简介',
          tags: ['story'],
          updatedAt: '2026-08-29T00:00:00+08:00',
        }),
      },
    });

    await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute(
      { view: 'basic' },
      invocation(),
    )).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        view: 'basic',
        value: { tags: ['story'] },
      },
    });
  });

  it.each([2, 4])(
    'requires a full reload when a server inspect returns revision %i against local revision 3',
    async (serverRevision) => {
      const coordinator = new DraftMutationCoordinator({
        draftId: editor().draft.draftId,
        revision: 3,
      });
      const getBasicSection = vi.fn<WorkshopDraftToolApi['getBasicSection']>(async () => ({
        draftId: editor().draft.draftId,
        revision: serverRevision,
        version: '1.0.0',
        displayName: '跨标签页内容',
        summary: '必须重新载入整个编辑器',
        tags: [],
        updatedAt: '2026-08-29T00:02:00+08:00',
      }));
      const tools = createWorkshopDraftTools({
        coordinator,
        editor: editor(),
        currentBinding: null,
        getCurrentBinding: () => null,
        getStructuralAnchor: () => null,
        invalidateCurrentBinding: vi.fn(),
        mutationToolsEnabled: true,
        onSubmitted: vi.fn(),
        api: { getBasicSection },
      });

      await expect(tool(tools, 'daoyuan.workshop.inspect_draft').execute(
        { view: 'basic' },
        invocation(),
      )).resolves.toMatchObject({
        schemaVersion: 1,
        ok: false,
        error: {
          code: 'DRAFT_RELOAD_REQUIRED',
          details: { committed: false, action: 'reload_draft' },
        },
      });
      expect(getBasicSection).toHaveBeenCalledWith(editor().draft.draftId);
      expect(coordinator.getSnapshot().revision).toBe(3);
    },
  );

  it('routes every non-section read tool through its existing client', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const searchRegistryTargets = vi.fn(async () => []);
    const getDraftResolutionPreview = vi.fn<WorkshopDraftToolApi['getDraftResolutionPreview']>(async () => ({
      draftId: editor().draft.draftId,
      revision: 3,
      version: { status: 'valid', value: '1.0.0' },
      resolvable: true,
      compatibleCoreVersions: [],
      attempts: [],
    }));
    const searchWikiKnowledge = vi.fn(async () => ({
      query: '林若悠',
      scope: 'all',
      version: 'v53',
      results: [],
      total: 0,
      nextCursor: null,
    }));
    const readWikiKnowledge = vi.fn(async () => ({
      canonicalPath: '/v53/characters/lin-ruoyou',
      markdown: '# 林若悠',
    }));
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => null,
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: {
        searchRegistryTargets,
        getDraftResolutionPreview,
        searchWikiKnowledge,
        readWikiKnowledge,
      },
    });
    const signal = new AbortController().signal;

    await tool(tools, 'daoyuan.workshop.search_registry_targets').execute(
      { query: '测试目标' },
      { signal },
    );
    expect(searchRegistryTargets).toHaveBeenCalledWith('测试目标');

    await tool(tools, 'daoyuan.workshop.manage_dependencies').execute({ action: 'preview' }, { signal });
    expect(getDraftResolutionPreview).toHaveBeenCalledWith(editor().draft.draftId);

    await tool(tools, 'daoyuan.wiki.search').execute({
      query: '林若悠',
      scope: 'all',
      version: 'v53',
      limit: 5,
      cursor: 'opaque-search-continuation',
    }, { signal });
    expect(searchWikiKnowledge).toHaveBeenCalledWith({
      query: '林若悠',
      scope: 'all',
      version: 'v53',
      limit: 5,
      cursor: 'opaque-search-continuation',
    }, signal);

    await tool(tools, 'daoyuan.wiki.read').execute({
      canonicalPath: '/v53/characters/lin-ruoyou',
    }, { signal });
    expect(readWikiKnowledge).toHaveBeenCalledWith({
      canonicalPath: '/v53/characters/lin-ruoyou',
    }, signal);
  });

  it('reloads the mounted release projection after starting validation', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const releaseLoad = vi.fn(async () => ({
      revision: 4,
      value: { validationStatus: 'queued' },
    }));
    coordinator.register('release', {
      revision: 3,
      value: { validationStatus: 'none' },
    }, {
      load: releaseLoad,
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const startValidation = vi.fn<WorkshopDraftToolApi['startValidation']>(
      async (_draftId, expectedRevision) => ({
        purpose: 'draft_gate',
        validationRunId: '01890f00-0000-7000-8000-000000000004',
        revision: expectedRevision + 1,
        rulesetVersion: 'rules-v1',
        matchesDraftRevision: true,
        staleReasons: [],
        isStale: false,
        status: 'queued',
        canSubmit: false,
      }),
    );
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'release',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { startValidation },
    });

    await expect(tool(tools, 'daoyuan.workshop.validate_draft').execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: { revision: 4, status: 'queued' },
    });
    expect(startValidation).toHaveBeenCalledWith(editor().draft.draftId, 3);
    expect(releaseLoad).toHaveBeenCalledOnce();
    expect(coordinator.getSectionSnapshot('release')?.value).toEqual({
      validationStatus: 'queued',
    });
  });

  it.each([
    {
      action: 'create',
      input: {
        action: 'create',
        expectedRevision: 3,
        type: 'worldbook',
        label: '新条目',
      },
      apiName: 'createEntry',
      apiResult: {
        revision: 4,
        changed: true,
        entryId: 'entry_01890f00-0000-7000-8000-000000000006',
      },
      expectedInput: {
        draftId: editor().draft.draftId,
        expectedRevision: 3,
        type: 'worldbook',
        label: '新条目',
      },
    },
    {
      action: 'convert',
      input: {
        action: 'convert',
        expectedRevision: 3,
        entryId: 'entry_01890f00-0000-7000-8000-000000000003',
        targetType: 'character',
      },
      apiName: 'convertEntry',
      apiResult: { revision: 4, changed: true },
      expectedInput: {
        draftId: editor().draft.draftId,
        expectedRevision: 3,
        entryId: 'entry_01890f00-0000-7000-8000-000000000003',
        targetType: 'character',
      },
    },
    {
      action: 'reorder',
      input: {
        action: 'reorder',
        expectedRevision: 3,
        worldbookOrder: ['entry_01890f00-0000-7000-8000-000000000003'],
        regexOrder: [],
      },
      apiName: 'reorderEntries',
      apiResult: { revision: 4, changed: true },
      expectedInput: {
        draftId: editor().draft.draftId,
        expectedRevision: 3,
        worldbookOrder: ['entry_01890f00-0000-7000-8000-000000000003'],
        regexOrder: [],
      },
    },
  ] as const)(
    'maps manage_entries $action to its existing command and entries reload',
    async ({ action, input, apiName, apiResult, expectedInput }) => {
      const entries = { entries: [], worldbookOrder: [], regexOrder: [] };
      const { coordinator, load } = coordinatorWithMountedSection(
        'entries',
        entries,
        entries,
      );
      const mutate = vi.fn(async () => apiResult);
      const tools = createWorkshopDraftTools({
        coordinator,
        editor: editor(),
        currentBinding: null,
        getCurrentBinding: () => null,
        getStructuralAnchor: () => 'entries',
        invalidateCurrentBinding: vi.fn(),
        mutationToolsEnabled: true,
        onSubmitted: vi.fn(),
        api: { [apiName]: mutate } as Partial<WorkshopDraftToolApi>,
      });

      await expect(tool(tools, 'daoyuan.workshop.manage_entries').execute(
        input,
        invocation(),
      )).resolves.toMatchObject({
        schemaVersion: 1,
        ok: true,
        data: { action, revision: 4 },
      });
      expect(mutate).toHaveBeenCalledWith(expectedInput);
      expect(load).toHaveBeenCalledOnce();
    },
  );

  it.each(['append', 'replace'] as const)(
    'maps Tavern JSON %s import and only invalidates a selected entry for replace',
    async (mode) => {
      const entries = { entries: [], worldbookOrder: [], regexOrder: [] };
      const { coordinator, load } = coordinatorWithMountedSection(
        'entries',
        entries,
        entries,
      );
      const entrySectionId = 'entry:entry_01890f00-0000-7000-8000-000000000003';
      const entryLoad = vi.fn(async () => ({
        revision: 4,
        value: {
          version: '1.0.0', displayName: '当前条目', summary: '', tags: [],
        },
      }));
      coordinator.register(entrySectionId, {
        revision: 3,
        value: {
          version: '1.0.0', displayName: '当前条目', summary: '', tags: [],
        },
      }, {
        load: entryLoad,
        save: async (_value, revision) => ({ revision, changed: false }),
      });
      let active = true;
      const onTargetRemoved = vi.fn();
      const current: CurrentDraftSectionBinding<BasicValue> = {
        token: 'entry-import-binding',
        sectionId: entrySectionId,
        target: {
          kind: 'entry',
          label: '当前条目',
          identity: 'entry_01890f00-0000-7000-8000-000000000003',
        },
        valueSchema: basicValueSchema,
        editable: true,
        isCurrent: () => active,
        onTargetRemoved,
      };
      const importEntries = vi.fn<WorkshopDraftToolApi['importEntries']>(async () => ({
        revision: 4,
        changed: true,
      }));
      const tools = createWorkshopDraftTools({
        coordinator,
        editor: editor(),
        currentBinding: current,
        getCurrentBinding: () => active ? current : null,
        invalidateCurrentBinding: () => { active = false; },
        mutationToolsEnabled: true,
        onSubmitted: vi.fn(),
        api: { importEntries },
      });
      const tavernJson = JSON.stringify({
        id: '123e4567-e89b-42d3-a456-426614174000',
        scriptName: '清理空行',
        findRegex: '/\\n{3,}/g',
        replaceString: '\n\n',
        placement: [0],
        disabled: false,
        markdownOnly: false,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: -1,
        maxDepth: null,
      });

      await expect(tool(tools, 'daoyuan.workshop.manage_entries').execute({
        action: 'import',
        expectedRevision: 3,
        mode,
        tavernJson,
      }, invocation())).resolves.toMatchObject({
        schemaVersion: 1,
        ok: true,
        data: { action: 'import', mode, importedCount: 1, revision: 4 },
      });
      expect(importEntries).toHaveBeenCalledWith({
        draftId: editor().draft.draftId,
        expectedRevision: 3,
        mode,
        entries: [expect.objectContaining({ type: 'regex' })],
      });
      expect(load).toHaveBeenCalledOnce();
      expect(entryLoad).not.toHaveBeenCalled();
      expect(onTargetRemoved).toHaveBeenCalledTimes(mode === 'replace' ? 1 : 0);
      expect(active).toBe(mode === 'append');
    },
  );

  it('reloads every mounted asset-reference section after deleting an existing asset', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const assetId = 'asset_01890f00-0000-7000-8000-000000000005';
    const asset = {
      assetId,
      label: '配图',
      path: 'assets/illustration.webp',
      source: 'draft_private' as const,
      mimeType: 'image/webp' as const,
      width: 100,
      height: 100,
      byteLength: 1_024,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: editor().draft.draftId,
        assetId,
        contentVersion: '0'.repeat(64),
      },
    };
    const loadAssets = vi.fn(async () => ({ revision: 4, value: [] }));
    const loadReadme = vi.fn(async () => ({ revision: 4, value: '' }));
    const loadEntry = vi.fn(async () => ({ revision: 4, value: { type: 'entry' } }));
    const loadStyle = vi.fn(async () => ({ revision: 4, value: '' }));
    const loadStyleList = vi.fn(async () => ({ revision: 4, value: [] }));
    const noSave = async (_value: unknown, revision: number) => ({
      revision,
      changed: false,
    });
    coordinator.register('assets', { revision: 3, value: [asset] }, {
      load: loadAssets,
      save: noSave,
    });
    coordinator.register('readme', { revision: 3, value: '![配图](assets/illustration.webp)' }, {
      load: loadReadme,
      save: noSave,
    });
    coordinator.register('entry:entry_01890f00-0000-7000-8000-000000000003', {
      revision: 3,
      value: { type: 'entry' },
    }, { load: loadEntry, save: noSave });
    coordinator.register('style:assets/theme.css', {
      revision: 3,
      value: 'url("./illustration.webp")',
    }, { load: loadStyle, save: noSave });
    coordinator.register('style-list', { revision: 3, value: [] }, {
      load: loadStyleList,
      save: noSave,
    });
    const deleteAsset = vi.fn<WorkshopDraftToolApi['deleteAsset']>(
      async ({ expectedRevision }) => ({
        draftId: editor().draft.draftId,
        revision: expectedRevision + 1,
        changed: true,
        payloadBytes: 0,
        assetId,
      }),
    );
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'assets',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { deleteAsset },
    });

    await expect(tool(tools, 'daoyuan.workshop.manage_assets').execute({
      action: 'delete',
      expectedRevision: 3,
      assetId,
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: { action: 'delete', assetId, revision: 4 },
    });
    expect(deleteAsset).toHaveBeenCalledWith({
      draftId: editor().draft.draftId,
      expectedRevision: 3,
      assetId,
    });
    expect(loadAssets).toHaveBeenCalledOnce();
    expect(loadReadme).toHaveBeenCalledOnce();
    expect(loadEntry).toHaveBeenCalledOnce();
    expect(loadStyle).toHaveBeenCalledOnce();
    expect(loadStyleList).toHaveBeenCalledOnce();
  });

  it('maps asset rename and reloads every mounted reference projection', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const assetId = 'asset_01890f00-0000-7000-8000-000000000005';
    const asset = {
      assetId,
      label: '配图',
      path: 'assets/illustration.webp',
      source: 'draft_private' as const,
      mimeType: 'image/webp' as const,
      width: 100,
      height: 100,
      byteLength: 1_024,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: editor().draft.draftId,
        assetId,
        contentVersion: '0'.repeat(64),
      },
    };
    const reloads = new Map<string, ReturnType<typeof vi.fn>>();
    const mount = (sectionId: string, value: unknown, reloaded: unknown) => {
      const load = vi.fn(async () => ({ revision: 4, value: reloaded }));
      reloads.set(sectionId, load);
      coordinator.register(sectionId, { revision: 3, value }, {
        load,
        save: async (_next, revision) => ({ revision, changed: false }),
      });
    };
    mount('assets', [asset], [{ ...asset, path: 'assets/renamed.webp' }]);
    mount('readme', '![配图](assets/illustration.webp)', '![配图](assets/renamed.webp)');
    mount('entry:entry_01890f00-0000-7000-8000-000000000003', {
      type: 'entry',
    }, { type: 'entry' });
    mount('style:assets/theme.css', 'url("./illustration.webp")', 'url("./renamed.webp")');
    mount('style-list', [{ path: 'assets/theme.css', byteLength: 26, order: 0 }], [{
      path: 'assets/theme.css',
      byteLength: 21,
      order: 0,
    }]);
    const renameAsset = vi.fn<WorkshopDraftToolApi['renameAsset']>(async () => ({
      draftId: editor().draft.draftId,
      revision: 4,
      changed: true,
      payloadBytes: 0,
      assetId,
      path: 'assets/renamed.webp',
    }));
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'assets',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { renameAsset },
    });

    await expect(tool(tools, 'daoyuan.workshop.manage_assets').execute({
      action: 'rename',
      expectedRevision: 3,
      assetId,
      path: 'assets/renamed.webp',
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        action: 'rename',
        assetId,
        path: 'assets/renamed.webp',
        revision: 4,
      },
    });
    expect(renameAsset).toHaveBeenCalledWith({
      draftId: editor().draft.draftId,
      expectedRevision: 3,
      assetId,
      path: 'assets/renamed.webp',
    });
    for (const load of reloads.values()) expect(load).toHaveBeenCalledOnce();
  });

  it('reloads mounted cross-references when explicitly deleting the cover', async () => {
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    const assetId = 'asset_01890f00-0000-7000-8000-000000000005';
    const cover = {
      assetId,
      label: '封面',
      path: WORKSHOP_COVER_ASSET_PATH,
      source: 'draft_private' as const,
      mimeType: 'image/webp' as const,
      width: 160,
      height: 90,
      byteLength: 1_024,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: editor().draft.draftId,
        assetId,
        contentVersion: '0'.repeat(64),
      },
    };
    const reloads = new Map<string, ReturnType<typeof vi.fn>>();
    const mount = (sectionId: string, value: unknown, reloaded: unknown) => {
      const load = vi.fn(async () => ({ revision: 4, value: reloaded }));
      reloads.set(sectionId, load);
      coordinator.register(sectionId, { revision: 3, value }, {
        load,
        save: async (_next, revision) => ({ revision, changed: false }),
      });
    };
    mount('assets', [cover], []);
    mount('readme', `![封面](${WORKSHOP_COVER_ASSET_PATH})`, '');
    mount('entry:entry_01890f00-0000-7000-8000-000000000003', { type: 'entry' }, {
      type: 'entry',
    });
    mount('style:assets/theme.css', `url("./${WORKSHOP_COVER_ASSET_PATH}")`, '');
    mount('style-list', [{ path: 'assets/theme.css', byteLength: 20, order: 0 }], [{
      path: 'assets/theme.css',
      byteLength: 0,
      order: 0,
    }]);
    const deleteCover = vi.fn<WorkshopDraftToolApi['deleteCover']>(
      async ({ expectedRevision }) => ({
        draftId: editor().draft.draftId,
        revision: expectedRevision + 1,
        changed: true,
        payloadBytes: 0,
        assetId,
      }),
    );
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: null,
      getCurrentBinding: () => null,
      getStructuralAnchor: () => 'assets',
      invalidateCurrentBinding: vi.fn(),
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { deleteCover },
    });

    await expect(tool(tools, 'daoyuan.workshop.manage_assets').execute({
      action: 'delete_cover',
      expectedRevision: 3,
      assetId,
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        action: 'delete_cover',
        assetId,
        revision: 4,
        editorPath: expect.stringMatching(/\/basic$/u),
      },
    });
    expect(deleteCover).toHaveBeenCalledWith({
      draftId: editor().draft.draftId,
      expectedRevision: 3,
      assetId,
    });
    for (const load of reloads.values()) expect(load).toHaveBeenCalledOnce();
  });

  it('invalidates a deleted mounted entry without reloading the removed slice', async () => {
    const entryAdapter = {
      load: vi.fn(async () => {
        throw new Error('A deleted entry must not be reloaded');
      }),
      save: async (_value: BasicValue, revision: number) => ({ revision, changed: false }),
    } satisfies DraftSectionAdapter<BasicValue>;
    const coordinator = new DraftMutationCoordinator({
      draftId: editor().draft.draftId,
      revision: 3,
    });
    coordinator.register('entry:entry_01890f00-0000-7000-8000-000000000003', {
      revision: 3,
      value: {
        version: '1.0.0', displayName: '当前条目', summary: '', tags: [],
      },
    }, entryAdapter);
    const listLoad = vi.fn(async () => ({
      revision: 4,
      value: { entries: [], worldbookOrder: [], regexOrder: [] },
    }));
    coordinator.register('entries', {
      revision: 3,
      value: { entries: [], worldbookOrder: [], regexOrder: [] },
    }, {
      load: listLoad,
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    let active = true;
    const onTargetRemoved = vi.fn();
    const current: CurrentDraftSectionBinding<BasicValue> = {
      token: 'entry-binding',
      sectionId: 'entry:entry_01890f00-0000-7000-8000-000000000003',
      target: {
        kind: 'entry',
        label: '当前条目',
        identity: 'entry_01890f00-0000-7000-8000-000000000003',
      },
      valueSchema: basicValueSchema,
      editable: true,
      isCurrent: () => active,
      onTargetRemoved,
    };
    const deleteEntry = vi.fn(async ({ expectedRevision }: { expectedRevision: number }) => ({
      revision: expectedRevision + 1,
      changed: true,
    }));
    const tools = createWorkshopDraftTools({
      coordinator,
      editor: editor(),
      currentBinding: current,
      getCurrentBinding: () => active ? current : null,
      invalidateCurrentBinding: () => { active = false; },
      mutationToolsEnabled: true,
      onSubmitted: vi.fn(),
      api: { deleteEntry },
    });

    const result = await tool(
      tools,
      'daoyuan.workshop.manage_entries',
    ).execute({
      action: 'delete',
      expectedRevision: 3,
      entryId: 'entry_01890f00-0000-7000-8000-000000000003',
    }, invocation());

    expect(result).toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: {
        action: 'delete',
        revision: 4,
        editorPath: expect.stringMatching(/\/entries$/u),
      },
    });
    expect(entryAdapter.load).not.toHaveBeenCalled();
    expect(listLoad).toHaveBeenCalledOnce();
    expect(onTargetRemoved).toHaveBeenCalledOnce();
    expect(active).toBe(false);

    const staleRead = await tool(
      tools,
      'daoyuan.workshop.read_current_section',
    ).execute({}, invocation());
    expect(staleRead).toMatchObject({
      schemaVersion: 1,
      ok: false,
      error: { code: 'CURRENT_SECTION_CHANGED' },
    });
  });
});

const openingId = 'entry_01890f00-0000-7000-8000-000000000010';
const siblingOpeningId = 'entry_01890f00-0000-7000-8000-000000000011';
const foxPreset = {
  displayName: '失忆的小琳狐', scope: 'complete' as const,
  values: { mode: 'simple' as const, protagonist: { name: '小琳狐' }, opening: { kind: 'fixed' as const, text: '溪边传来了妞妞的金铃声。' } },
};

function openingToolsHarness() {
  let revision = 3;
  let value: import('../api/opening-presets').OpeningPresetsValue = {
    openingPresets: { [openingId]: { ...foxPreset, displayName: '原有预设' } },
    openingPresetOrder: [openingId],
  };
  const coordinator = new DraftMutationCoordinator({ draftId: editor().draft.draftId, revision });
  const read = async () => ({ revision, value: structuredClone(value) });
  const save = async (next: typeof value, expectedRevision: number) => {
    if (expectedRevision !== revision) throw new Error('Unexpected stale write');
    value = structuredClone(next); revision += 1;
    return { revision, changed: true };
  };
  coordinator.register('opening-presets', { revision, value: structuredClone(value) }, { load: read, save });
  const api: Partial<WorkshopDraftToolApi> = {
    getOpeningPresets: async () => ({ draftId: editor().draft.draftId, revision, ...structuredClone(value) }),
    saveOpeningPresets: async (_draftId, expectedRevision, next) => ({ ...(await save(next, expectedRevision)), draftId: editor().draft.draftId, payloadBytes: 1024 }),
  };
  const tools = createWorkshopDraftTools({
    coordinator, editor: editor(), currentBinding: null, getCurrentBinding: () => null,
    getStructuralAnchor: () => 'opening-presets', invalidateCurrentBinding: vi.fn(),
    mutationToolsEnabled: true, onSubmitted: vi.fn(), api,
  });
  return { coordinator, tools, api, read, save };
}

describe('opening preset WebMCP management', () => {
  it('creates a complete preset after saving human edits and keeps the existing preset', async () => {
    const h = openingToolsHarness();
    const local = (await h.read()).value;
    local.openingPresets[openingId]!.displayName = '用户尚未保存的标题';
    h.coordinator.update('opening-presets', local);
    await expect(tool(h.tools, 'daoyuan.workshop.inspect_draft').execute({ view: 'opening_preset', entryId: openingId }))
      .resolves.toMatchObject({ ok: true, data: { source: 'mounted', value: { displayName: '用户尚未保存的标题' } } });
    await expect(tool(h.tools, 'daoyuan.workshop.manage_opening_presets').execute({ action: 'create', expectedRevision: 3, value: foxPreset }))
      .resolves.toMatchObject({ ok: true, data: { action: 'create', revision: 5, changed: true } });
    const persisted = await h.read();
    const newId = persisted.value.openingPresetOrder[1]!;
    expect(persisted.value.openingPresetOrder).toEqual([openingId, newId]);
    expect(persisted.value.openingPresets[newId]).toEqual(foxPreset);
    expect(persisted.value.openingPresets[openingId]!.displayName).toBe('用户尚未保存的标题');
    expect(h.coordinator.getSectionSnapshot('opening-presets')?.value).toEqual(persisted.value);
  });

  it('updates, reorders and deletes only the selected preset', async () => {
    const h = openingToolsHarness();
    await h.save({ openingPresets: { [openingId]: foxPreset, [siblingOpeningId]: { ...foxPreset, displayName: '保留的预设' } }, openingPresetOrder: [openingId, siblingOpeningId] }, 3);
    h.coordinator.register('opening-presets', await h.read(), { load: h.read, save: h.save });
    const manage = tool(h.tools, 'daoyuan.workshop.manage_opening_presets');
    const partial = { displayName: '一段情景', scope: 'partial', values: { opening: { kind: 'generated', scene: '桃花瘴外的小路。' } } };
    await expect(manage.execute({ action: 'update', expectedRevision: 4, entryId: openingId, value: partial }))
      .resolves.toMatchObject({ ok: true, data: { revision: 5 } });
    expect((await h.read()).value.openingPresets[openingId]).toEqual(partial);
    await expect(manage.execute({ action: 'reorder', expectedRevision: 5, openingPresetOrder: [siblingOpeningId, openingId] }))
      .resolves.toMatchObject({ ok: true, data: { revision: 6 } });
    expect((await h.read()).value.openingPresetOrder).toEqual([siblingOpeningId, openingId]);
    await expect(manage.execute({ action: 'delete', expectedRevision: 6, entryId: openingId }))
      .resolves.toMatchObject({ ok: true, data: { revision: 7 } });
    expect((await h.read()).value).toEqual({ openingPresets: { [siblingOpeningId]: { ...foxPreset, displayName: '保留的预设' } }, openingPresetOrder: [siblingOpeningId] });
  });

  it('rejects stale revisions, missing targets and incomplete orders without writing', async () => {
    const h = openingToolsHarness();
    const manage = tool(h.tools, 'daoyuan.workshop.manage_opening_presets');
    await expect(manage.execute({ action: 'create', expectedRevision: 2, value: foxPreset }))
      .resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    await expect(manage.execute({ action: 'delete', expectedRevision: 3, entryId: siblingOpeningId }))
      .resolves.toMatchObject({ ok: false, error: { code: 'OPENING_PRESET_NOT_FOUND' } });
    await expect(manage.execute({ action: 'reorder', expectedRevision: 3, openingPresetOrder: [] }))
      .resolves.toMatchObject({ ok: false, error: { code: 'INVALID_PRESET_ORDER' } });
    expect((await h.read()).revision).toBe(3);
  });

  it('rejects invalid content and cancellation before writes', async () => {
    const h = openingToolsHarness();
    const manage = tool(h.tools, 'daoyuan.workshop.manage_opening_presets');
    await expect(manage.execute({ action: 'create', expectedRevision: 3, value: { ...foxPreset, values: { mode: 'simple', protagonist: {} } } })).rejects.toThrow();
    const controller = new AbortController(); controller.abort();
    await expect(manage.execute({ action: 'create', expectedRevision: 3, value: foxPreset }, { signal: controller.signal }))
      .resolves.toMatchObject({ ok: false, error: { code: 'INVOCATION_ABORTED' } });
    expect((await h.read()).revision).toBe(3);
  });

  it('reads saved presets from other sections and rejects a stale server read', async () => {
    const h = openingToolsHarness();
    const create = (api: Partial<WorkshopDraftToolApi>) => createWorkshopDraftTools({
      coordinator: h.coordinator, editor: editor(), currentBinding: null, getCurrentBinding: () => null,
      getStructuralAnchor: () => null, invalidateCurrentBinding: vi.fn(), mutationToolsEnabled: false, onSubmitted: vi.fn(), api,
    });
    const inspect = tool(create(h.api), 'daoyuan.workshop.inspect_draft');
    await expect(inspect.execute({ view: 'opening_presets' })).resolves.toMatchObject({ ok: true, data: { source: 'server', presets: [{ entryId: openingId, displayName: '原有预设', scope: 'complete' }] } });
    await expect(inspect.execute({ view: 'opening_preset', entryId: openingId })).resolves.toMatchObject({ ok: true, data: { value: { ...foxPreset, displayName: '原有预设' } } });
    const stale = tool(create({ ...h.api, getOpeningPresets: async () => ({ ...(await h.api.getOpeningPresets!('')), revision: 4 }) }), 'daoyuan.workshop.inspect_draft');
    await expect(stale.execute({ view: 'opening_presets' })).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_RELOAD_REQUIRED' } });
  });
});

function dependencyToolsHarness(editable = true) {
  let revision = 3;
  let value = { dependencies: { 'daoyuan.regex.workshop_character_injection': '^5.3.0', 'dlc:daoyuan.example': '^1.0.0' }, conflicts: { 'dlc:daoyuan.other': '*' } } as { dependencies: Record<string, string>; conflicts: Record<string, string> };
  const coordinator = new DraftMutationCoordinator({ draftId: editor().draft.draftId, revision });
  const read = async () => ({ revision, value: structuredClone(value) });
  const save = async (next: typeof value, expectedRevision: number) => {
    if (revision !== expectedRevision) throw new Error('Unexpected stale write');
    value = structuredClone(next); revision += 1; return { revision, changed: true };
  };
  coordinator.register('relations', { revision, value: structuredClone(value) }, { load: read, save });
  const tools = createWorkshopDraftTools({
    coordinator, editor: editor(), currentBinding: null, getCurrentBinding: () => null,
    getStructuralAnchor: () => 'relations', invalidateCurrentBinding: vi.fn(), mutationToolsEnabled: editable, onSubmitted: vi.fn(),
    api: {
      getRelationsSection: async () => ({ draftId: editor().draft.draftId, revision, ...structuredClone(value) }),
      saveRelationsSection: async (_draftId, expectedRevision, next) => save(next, expectedRevision),
      getDraftResolutionPreview: async () => ({ draftId: editor().draft.draftId, revision, version: { status: 'valid', value: '1.0.0' }, resolvable: true, compatibleCoreVersions: [], attempts: [] }),
    },
  });
  return { tools, read, coordinator };
}

describe('MOD dependency WebMCP management', () => {
  it('saves human changes first and preserves conflicts and unrelated dependencies', async () => {
    const h = dependencyToolsHarness();
    const human = (await h.read()).value;
    human.dependencies['dlc:daoyuan.human'] = '^2.0.0';
    h.coordinator.update('relations', human);
    const manage = tool(h.tools, 'daoyuan.workshop.manage_dependencies');
    await expect(manage.execute({ action: 'set', expectedRevision: 3, targetId: 'dlc:daoyuan.example', range: '^1.1.0' }))
      .resolves.toMatchObject({ ok: true, data: { revision: 5 } });
    const updated = (await h.read()).value;
    expect(updated).toEqual({ ...human, dependencies: { ...human.dependencies, 'dlc:daoyuan.example': '^1.1.0' } });
    await expect(manage.execute({ action: 'remove', expectedRevision: 5, targetId: 'dlc:daoyuan.example' }))
      .resolves.toMatchObject({ ok: true, data: { revision: 6 } });
    const remaining = (await h.read()).value;
    expect(remaining.dependencies).toEqual({ 'daoyuan.regex.workshop_character_injection': '^5.3.0', 'dlc:daoyuan.human': '^2.0.0' });
    expect(remaining.conflicts).toEqual(human.conflicts);
    await expect(manage.execute({ action: 'preview' })).resolves.toMatchObject({ ok: true, data: { revision: 6, resolvable: true } });
  });

  it('rejects invalid dependency IDs, invalid ranges and stale revisions', async () => {
    const h = dependencyToolsHarness();
    const manage = tool(h.tools, 'daoyuan.workshop.manage_dependencies');
    await expect(manage.execute({ action: 'set', expectedRevision: 3, targetId: '__proto__', range: '*' })).rejects.toThrow();
    await expect(manage.execute({ action: 'set', expectedRevision: 3, targetId: 'dlc:daoyuan.example', range: 'not a version' })).rejects.toThrow();
    await expect(manage.execute({ action: 'remove', expectedRevision: 2, targetId: 'dlc:daoyuan.example' })).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_REVISION_CHANGED' } });
    expect((await h.read()).revision).toBe(3);
  });

  it('keeps compatibility preview available for a frozen draft while rejecting mutations', async () => {
    const h = dependencyToolsHarness(false);
    const manage = tool(h.tools, 'daoyuan.workshop.manage_dependencies');
    expect(manage.annotations).toMatchObject({ readOnlyHint: true });
    await expect(manage.execute({ action: 'preview' })).resolves.toMatchObject({ ok: true });
    await expect(manage.execute({ action: 'remove', expectedRevision: 3, targetId: 'dlc:daoyuan.example' })).rejects.toThrow();
    expect((await h.read()).revision).toBe(3);
  });
});
