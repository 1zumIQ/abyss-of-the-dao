import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { describe, expect, it, vi } from 'vitest';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';

import {
  authoringDraftBasicSliceValueSchemaV1,
  type AuthoringDraftBasicValue,
} from '@daoyuan/domain/mod-content/draft';
import {
  type WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { DraftRegexEntryReference } from '@daoyuan/domain/entry-content/resource';

import { WorkshopAuthoringApiError } from '../api/request';
import {
  DraftMutationCoordinator,
  type DraftSectionAdapter,
} from '../state/draft-mutation-coordinator';
import {
  createWorkshopDraftTools,
  type CreateWorkshopDraftToolsOptions,
  type CurrentDraftSectionBinding,
  type WorkshopDraftToolApi,
} from './workshop-draft-tools';
import { workshopDraftWebMcpValueSchemas } from './draft-tool-contracts';

type BasicValue = AuthoringDraftBasicValue;

const basicValueSchema = authoringDraftBasicSliceValueSchemaV1;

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

const draftId = editor().draft.draftId;
const entryId = 'entry_01890f00-0000-7000-8000-000000000003';
const validationRunId = '01890f00-0000-7000-8000-000000000004';

const originalBasic: BasicValue = {
  version: '1.0.0',
  displayName: '原始标题',
  summary: '原始简介',
  tags: ['story'],
};

const emptyEntries = () => ({ entries: [], worldbookOrder: [], regexOrder: [], scriptOrder: [] });

const unchangedSave = async (_value: unknown, revision: number) => ({ revision, changed: false });

function queuedValidationRun(revision = 3) {
  return {
    purpose: 'draft_gate' as const,
    validationRunId,
    revision,
    rulesetVersion: 'rules-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'queued' as const,
    canSubmit: false as const,
  };
}

function draftCoordinator(): DraftMutationCoordinator {
  return new DraftMutationCoordinator({ draftId, revision: 3 });
}

function registeredBasicCoordinator(
  adapter: Partial<DraftSectionAdapter<BasicValue>> = {},
): DraftMutationCoordinator {
  const coordinator = draftCoordinator();
  coordinator.register('basic', { revision: 3, value: originalBasic }, {
    load: async () => ({ revision: 3, value: originalBasic }),
    save: unchangedSave,
    ...adapter,
  });
  return coordinator;
}

type UnboundSection<Value> = Omit<CurrentDraftSectionBinding<Value>, 'isCurrent'>;

const basicBinding: UnboundSection<BasicValue> = {
  token: 'binding-1',
  sectionId: 'basic',
  target: { kind: 'basic', label: 'Basic information' },
  valueSchema: basicValueSchema,
  editable: true,
};

function tool(
  tools: ReturnType<typeof createWorkshopDraftTools>,
  name: string,
) {
  const found = tools.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Missing tool: ${name}`);
  return found;
}

/** Tools without a current section binding unless the options supply one. */
function createTools(
  options: Partial<CreateWorkshopDraftToolsOptions> & Pick<CreateWorkshopDraftToolsOptions, 'coordinator'>,
) {
  return createWorkshopDraftTools({
    editor: editor(),
    currentBinding: null,
    getCurrentBinding: () => null,
    invalidateCurrentBinding: vi.fn(),
    mutationToolsEnabled: true,
    applyReleaseCommand: vi.fn(),
    ...options,
  });
}

/** Tools bound to one section until a tool invalidates the binding. */
function createBoundTools<Value>(
  section: UnboundSection<Value>,
  options: Partial<CreateWorkshopDraftToolsOptions> & Pick<CreateWorkshopDraftToolsOptions, 'coordinator'>,
) {
  const binding = { active: true };
  const current: CurrentDraftSectionBinding<Value> = { ...section, isCurrent: () => binding.active };
  const tools = createTools({
    currentBinding: current,
    getCurrentBinding: () => binding.active ? current : null,
    invalidateCurrentBinding: () => { binding.active = false; },
    ...options,
  });
  return { tools, current, binding };
}

/** A binding that stays current for the whole test. */
function pinnedBinding<Value>(section: UnboundSection<Value>) {
  const current: CurrentDraftSectionBinding<Value> = { ...section, isCurrent: () => true };
  return { currentBinding: current, getCurrentBinding: () => current };
}

function toolsForCoordinator(
  coordinator: DraftMutationCoordinator,
  api: Partial<WorkshopDraftToolApi>,
  structuralAnchor: string | null = null,
) {
  return createTools({ coordinator, getStructuralAnchor: () => structuralAnchor, api });
}

const invocation = () => ({ signal: new AbortController().signal });

type MountedSection = readonly [sectionId: string, initial: unknown, refreshed: unknown];

function coordinatorWithMountedSections(sections: readonly MountedSection[]) {
  const coordinator = draftCoordinator();
  const loads = new Map<string, ReturnType<typeof vi.fn>>();
  for (const [sectionId, initial, refreshed] of sections) {
    const load = vi.fn(async () => ({ revision: 4, value: refreshed }));
    loads.set(sectionId, load);
    coordinator.register(sectionId, { revision: 3, value: initial }, { load, save: unchangedSave });
  }
  return { coordinator, loads };
}

function coordinatorWithMountedSection(
  sectionId: string,
  value: unknown,
  reloadedValue: unknown = value,
) {
  const { coordinator, loads } = coordinatorWithMountedSections([[sectionId, value, reloadedValue]]);
  return { coordinator, load: loads.get(sectionId)! };
}

const currentEntryValue: BasicValue = {
  version: '1.0.0', displayName: '当前条目', summary: '', tags: [],
};

/** Mounts the open entry and binds it as the current section. */
function mountCurrentEntry(
  coordinator: DraftMutationCoordinator,
  load: DraftSectionAdapter<BasicValue>['load'],
) {
  const sectionId = `entry:${entryId}`;
  coordinator.register(sectionId, { revision: 3, value: currentEntryValue }, { load, save: unchangedSave });
  const onTargetRemoved = vi.fn();
  const section: UnboundSection<BasicValue> = {
    token: 'entry-binding',
    sectionId,
    target: { kind: 'entry', label: '当前条目', identity: entryId },
    valueSchema: basicValueSchema,
    editable: true,
    onTargetRemoved,
  };
  return { section, onTargetRemoved };
}

function assetFixture() {
  const assetId = 'asset_01890f00-0000-7000-8000-000000000005';
  return {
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
      draftId,
      assetId,
      contentVersion: '0'.repeat(64),
    },
  };
}

const illustration = assetFixture();
const cover = { ...assetFixture(), path: WORKSHOP_DYMOD_COVER_ASSET_PATH };

describe('createWorkshopDraftTools', () => {
  it('advertises the complete Draft surface without package deletion or escape hatches', () => {
    const { tools } = createBoundTools(basicBinding, { coordinator: registeredBasicCoordinator() });

    expect(tools.map(({ name }) => name)).toEqual([
      'daoyuan.workshop.read_authoring_guide',
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.read_entry_source',
      'daoyuan.workshop.read_current_section',
      'daoyuan.workshop.update_current_section',
      'daoyuan.workshop.list_targets',
      'daoyuan.workshop.manage_dependencies',
      'daoyuan.workshop.manage_opening_presets',
      'daoyuan.workshop.manage_entries',
      'daoyuan.workshop.manage_assets',
      'daoyuan.workshop.validate_draft',
      'daoyuan.workshop.submit_draft',
      'daoyuan.wiki.search',
      'daoyuan.wiki.read',
    ]);
    const inputContracts = JSON.stringify(tools.map(({ inputSchema }) => inputSchema));
    for (const forbiddenInput of ['draftId', 'sectionId', 'apiUrl', 'jsonPatch']) {
      expect(inputContracts).not.toContain(`"${forbiddenInput}"`);
    }

    for (const readOnlyName of [
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.read_entry_source',
      'daoyuan.workshop.read_current_section',
      'daoyuan.workshop.list_targets',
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
      permissions: Partial<WorkshopAuthoringEditorReadModelV1['permissions']>,
      editable: boolean,
    ) => {
      return createTools({
        coordinator: registeredBasicCoordinator(),
        editor: editor({ permissions: { ...editor().permissions, ...permissions } }),
        ...pinnedBinding({ ...basicBinding, editable }),
      }).map(({ name }) => name);
    };

    const readOnlyAuthor = createNames({ canEdit: false }, false);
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

    expect(createNames({ canValidate: false }, true)).not.toContain('daoyuan.workshop.validate_draft');
    expect(createNames({ canSubmit: false }, true)).not.toContain('daoyuan.workshop.submit_draft');
  });

  it('reads a Regex/script section as metadata and never offers to replace it whole', async () => {
    const reference: DraftRegexEntryReference = {
      type: 'regex',
      name: 'Tidy',
      enabled: true,
      localId: '550e8400-e29b-41d4-a716-446655440000',
      source: {
        kind: 'draft_private',
        privateObjectId: '01890f00-0000-7000-8000-000000000020',
        blobId: `sha256:${'ab'.repeat(32)}`,
        byteLength: 128,
      },
    };
    const coordinator = draftCoordinator();
    coordinator.register(`entry:${entryId}`, { revision: 3, value: reference }, {
      load: async () => ({ revision: 3, value: reference }),
      save: unchangedSave,
    });
    const getEntrySource = vi.fn<WorkshopDraftToolApi['getEntrySource']>(async () => ({
      draftId,
      revision: 3,
      entryId,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entry: { type: 'regex' as const, operation: 'add' as const, content: {
        id: reference.localId, scriptName: 'Tidy', disabled: false, runOnEdit: false, findRegex: 'snow',
        trimStrings: [], replaceString: '', placement: [2 as const], substituteRegex: 0, minDepth: null,
        maxDepth: null, markdownOnly: false, promptOnly: false,
      } },
    }));
    const tools = createTools({
      coordinator,
      ...pinnedBinding<DraftRegexEntryReference>({
        token: 'resource-binding',
        sectionId: `entry:${entryId}`,
        target: { kind: 'entry', label: 'Tidy', identity: entryId },
        valueSchema: workshopDraftWebMcpValueSchemas.entryResource as never,
        editable: false,
      }),
      api: { getEntrySource },
    });

    expect(tools.map(({ name }) => name)).not.toContain('daoyuan.workshop.update_current_section');
    await expect(tool(tools, 'daoyuan.workshop.read_current_section').execute({}, invocation()))
      .resolves.toMatchObject({ ok: true, data: { value: reference } });
    await expect(tool(tools, 'daoyuan.workshop.read_entry_source').execute({ entryId }, invocation()))
      .resolves.toMatchObject({ ok: true, data: { entryId, entry: { content: { findRegex: 'snow' } } } });
    expect(getEntrySource).toHaveBeenCalledExactlyOnceWith(draftId, entryId);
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
    const { tools } = createBoundTools(basicBinding, { coordinator });
    const update = tool(tools, 'daoyuan.workshop.update_current_section');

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
        target: { kind: 'basic', label: "Basic information" },
        revision: 3,
        generation: 1,
        savedGeneration: 0,
        value: { displayName: '尚未自动保存' },
      },
    });

    const stale = await update.execute({
      bindingToken: 'binding-1',
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { ...originalBasic, displayName: '不应写入', summary: '不应写入' },
    }, invocation());
    expect(stale).toMatchObject({
      schemaVersion: 1,
      ok: false,
      error: { code: 'CURRENT_SECTION_CHANGED' },
    });
    expect(save).not.toHaveBeenCalled();

    await expect(update.execute({
      bindingToken: 'binding-1',
      draftId,
      expectedGeneration: 1,
      expectedRevision: 3,
      value: { ...originalBasic, displayName: '不应接受越界身份', summary: '不应写入' },
    }, invocation())).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();

    const replacement = {
      version: '1.0.0',
      displayName: 'Agent 标题',
      summary: 'Agent 简介',
      tags: ['story', 'utility'],
    };
    const updated = await update.execute({
      bindingToken: 'binding-1',
      expectedGeneration: 1,
      expectedRevision: 3,
      value: replacement,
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
    expect(save).toHaveBeenCalledWith(replacement, 3);
  });

  it('keeps the draft unchanged when the host cancels before a replacement', async () => {
    const save = vi.fn(unchangedSave);
    const tools = createTools({
      coordinator: registeredBasicCoordinator({ save }),
      ...pinnedBinding(basicBinding),
    });
    const controller = new AbortController();
    controller.abort();

    await expect(tool(tools, 'daoyuan.workshop.update_current_section').execute({
      bindingToken: basicBinding.token,
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { ...originalBasic, displayName: '已取消的更新', summary: '不应保存' },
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
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const save = vi.fn(async () => {
      throw saveError;
    });
    const coordinator = registeredBasicCoordinator({ save });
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
        validationRunId,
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
    const applyReleaseCommand = vi.fn();
    const tools = createTools({
      coordinator,
      ...pinnedBinding(basicBinding),
      applyReleaseCommand,
      api: { submitDraft },
    });

    const result = await tool(tools, 'daoyuan.workshop.update_current_section').execute({
      bindingToken: basicBinding.token,
      expectedGeneration: 0,
      expectedRevision: 3,
      value: { ...originalBasic, displayName: '未保存的 Agent 标题', summary: '不能被提交绕过' },
    }, invocation());
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'DRAFT_OPERATION_FAILED' },
    });
    expect(JSON.stringify(result)).not.toContain(saveError.message);
    // A save adapter that raises a plain error is a bug: answered to the agent, and raised once.
    expect(reportError).toHaveBeenCalledExactlyOnceWith(saveError);
    vi.unstubAllGlobals();

    await expect(tool(tools, 'daoyuan.workshop.submit_draft').execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({
      ok: false,
      error: { code: 'DRAFT_SAVE_PENDING' },
    });
    expect(save).toHaveBeenCalledOnce();
    expect(submitDraft).not.toHaveBeenCalled();
    expect(applyReleaseCommand).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot().revision).toBe(3);
  });

  it('reads one validation run through its owning identity schema', async () => {
    const currentEditor = editor({
      validation: { ...queuedValidationRun(), queuedAt: '2026-08-29T00:00:30+08:00' },
    });
    const getEditorShell = vi.fn<WorkshopDraftToolApi['getEditorShell']>(
      async () => currentEditor,
    );
    const getValidationRun = vi.fn<WorkshopDraftToolApi['getValidationRun']>(
      async () => queuedValidationRun(),
    );
    const inspect = tool(createTools({
      coordinator: registeredBasicCoordinator(),
      editor: currentEditor,
      getStructuralAnchor: () => 'basic',
      api: { getEditorShell, getValidationRun },
    }), 'daoyuan.workshop.inspect_draft');

    await expect(inspect.execute({
      view: 'validation_run',
      validationRunId: 'not-a-validation-run',
    }, invocation())).rejects.toThrow();
    expect(getEditorShell).not.toHaveBeenCalled();
    expect(getValidationRun).not.toHaveBeenCalled();

    await expect(inspect.execute({
      view: 'validation_run',
      validationRunId: '01890f00-0000-7000-8000-000000000006',
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: false,
      error: { code: 'NOT_CURRENT_VALIDATION_RUN' },
    });
    expect(getEditorShell).toHaveBeenCalledOnce();
    expect(getValidationRun).not.toHaveBeenCalled();

    await expect(inspect.execute({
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
    const currentEditor = editor();
    const tools = createTools({
      coordinator: registeredBasicCoordinator(),
      editor: currentEditor,
      getStructuralAnchor: () => 'basic',
      api: { getEditorShell: async () => currentEditor },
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
      expectedArgs: [draftId],
    },
    {
      view: 'basic',
      input: { view: 'basic' },
      apiName: 'getBasicSection',
      apiResult: {
        draftId,
        revision: 3,
        version: '1.0.0',
        displayName: '基本信息',
        summary: '简介',
        tags: ['story'],
        updatedAt: '2026-08-29T00:00:00+08:00',
      },
      expectedArgs: [draftId],
    },
    {
      view: 'relations',
      input: { view: 'relations' },
      apiName: 'getRelationsSection',
      apiResult: { draftId, revision: 3, dependencies: [], conflicts: [] },
      expectedArgs: [draftId],
    },
    {
      view: 'readme',
      input: { view: 'readme' },
      apiName: 'getReadmeSection',
      apiResult: { draftId, revision: 3, readme: null, byteLength: 0 },
      expectedArgs: [draftId],
    },
    {
      view: 'entries',
      input: { view: 'entries' },
      apiName: 'getEntryList',
      apiResult: { draftId, revision: 3, entries: [] },
      expectedArgs: [draftId],
    },
    {
      view: 'entry',
      input: { view: 'entry', entryId },
      apiName: 'getEntry',
      apiResult: { draftId, revision: 3, entryId, entry: { type: 'worldbook', localId: 'lore' } },
      expectedArgs: [draftId, entryId],
    },
    {
      view: 'styles',
      input: { view: 'styles' },
      apiName: 'getStyleList',
      apiResult: { draftId, revision: 3, styles: [] },
      expectedArgs: [draftId],
    },
    {
      view: 'style',
      input: { view: 'style', path: 'assets/theme.css' },
      apiName: 'getStyle',
      apiResult: {
        draftId,
        revision: 3,
        path: 'assets/theme.css',
        content: ':root {}',
        byteLength: 8,
      },
      expectedArgs: [draftId, 'assets/theme.css'],
    },
    {
      view: 'assets',
      input: { view: 'assets' },
      apiName: 'getAssets',
      apiResult: { draftId, revision: 3, assets: [] },
      expectedArgs: [draftId],
    },
    {
      view: 'diff',
      input: { view: 'diff' },
      apiName: 'getDraftDiff',
      apiResult: { revision: 3, diff: { changed: true } },
      expectedArgs: [draftId],
    },
    {
      view: 'validation',
      input: { view: 'validation' },
      apiName: 'getEditorShell',
      apiResult: editor(),
      expectedArgs: [draftId],
    },
    {
      view: 'validation_findings',
      input: { view: 'validation_findings' },
      apiName: 'getValidationFindings',
      apiResult: {
        validationRunId,
        findings: [],
        total: 0,
        nextOffset: null,
      },
      expectedArgs: [draftId, 0],
    },
    {
      view: 'submission',
      input: { view: 'submission' },
      apiName: 'getEditorShell',
      apiResult: editor(),
      expectedArgs: [draftId],
    },
  ] as const)(
    'routes inspect_draft view $view through its owning read API',
    async ({ view, input, apiName, apiResult, expectedArgs }) => {
      const read = vi.fn(async () => apiResult);
      const tools = toolsForCoordinator(
        draftCoordinator(),
        { [apiName]: read } as Partial<WorkshopDraftToolApi>,
      );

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
    const tools = toolsForCoordinator(draftCoordinator(), {
      getBasicSection: async () => ({
        draftId,
        revision: 3,
        version: '1.0.0',
        displayName: '基本信息',
        summary: '简介',
        tags: ['story'],
        updatedAt: '2026-08-29T00:00:00+08:00',
      }),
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
      const coordinator = draftCoordinator();
      const getBasicSection = vi.fn<WorkshopDraftToolApi['getBasicSection']>(async () => ({
        draftId,
        revision: serverRevision,
        version: '1.0.0',
        displayName: '跨标签页内容',
        summary: '必须重新载入整个编辑器',
        tags: [],
        updatedAt: '2026-08-29T00:02:00+08:00',
      }));
      const tools = toolsForCoordinator(coordinator, { getBasicSection });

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
      expect(getBasicSection).toHaveBeenCalledWith(draftId);
      expect(coordinator.getSnapshot().revision).toBe(3);
    },
  );

  it('routes every non-section read tool through its existing client', async () => {
    const searchRegistryTargets = vi.fn(async () => []);
    const getDraftResolutionPreview = vi.fn<WorkshopDraftToolApi['getDraftResolutionPreview']>(async () => ({
      draftId,
      revision: 3,
      version: { status: 'valid', value: '1.0.0' },
      resolvable: true,
      compatibleCoreVersions: [],
      attempts: [],
      findings: [],
      replacements: { owners: [], issues: [] },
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
    const tools = toolsForCoordinator(draftCoordinator(), {
      searchRegistryTargets,
      getDraftResolutionPreview,
      searchWikiKnowledge,
      readWikiKnowledge,
    });
    const signal = new AbortController().signal;

    await tool(tools, 'daoyuan.workshop.list_targets').execute(
      { query: '测试目标' },
      { signal },
    );
    expect(searchRegistryTargets).toHaveBeenCalledWith('测试目标');

    await tool(tools, 'daoyuan.workshop.manage_dependencies').execute({ action: 'preview' }, { signal });
    expect(getDraftResolutionPreview).toHaveBeenCalledWith(draftId);

    const wikiSearch = {
      query: '林若悠',
      scope: 'all',
      version: 'v53',
      limit: 5,
      cursor: 'opaque-search-continuation',
    };
    await tool(tools, 'daoyuan.wiki.search').execute(wikiSearch, { signal });
    expect(searchWikiKnowledge).toHaveBeenCalledWith(wikiSearch, signal);

    const wikiRead = { canonicalPath: '/v53/characters/lin-ruoyou' };
    await tool(tools, 'daoyuan.wiki.read').execute(wikiRead, { signal });
    expect(readWikiKnowledge).toHaveBeenCalledWith(wikiRead, signal);
  });

  it.each([
    { operation: 'validate_draft', apiName: 'startValidation' },
    { operation: 'submit_draft', apiName: 'submitDraft' },
  ] as const)('retains $operation diagnostics after a failed Agent release action', async ({
    operation,
    apiName,
  }) => {
    const { coordinator } = coordinatorWithMountedSection('release', {
      validationStatus: 'none',
    });
    const failureId = '80756912-a984-4e28-92ec-b11e0062f2e4';
    const tools = toolsForCoordinator(coordinator, {
      [apiName]: vi.fn().mockRejectedValue(new WorkshopAuthoringApiError(
        503,
        'SERVICE_UNAVAILABLE',
        'The service is temporarily unavailable.',
        failureId,
        4_000,
      )),
    }, 'release');

    await expect(tool(tools, `daoyuan.workshop.${operation}`).execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'DRAFT_OPERATION_FAILED',
        details: { code: 'SERVICE_UNAVAILABLE', status: 503, failureId, retryAfterMilliseconds: 4_000 },
      },
    });

    expect(coordinator.getSectionSnapshot('release')).toMatchObject({
      state: 'error',
      code: 'SERVICE_UNAVAILABLE',
      failureId,
      operation,
    });
  });

  it('hands release commands issued outside the release section to the editor owner', async () => {
    const { coordinator } = coordinatorWithMountedSection('basic', { text: 'basic' });
    const queuedRun = queuedValidationRun(4);
    const startValidation = vi.fn<WorkshopDraftToolApi['startValidation']>(async () => queuedRun);
    const submitDraft = vi.fn<WorkshopDraftToolApi['submitDraft']>(async () => ({
      outcome: 'validation_pending',
      validation: { ...queuedRun, revision: 5 },
    }));
    const applyReleaseCommand = vi.fn();
    const tools = createTools({
      coordinator,
      getStructuralAnchor: () => 'basic',
      applyReleaseCommand,
      api: { startValidation, submitDraft },
    });

    await expect(tool(tools, 'daoyuan.workshop.validate_draft').execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({ ok: true });
    await expect(tool(tools, 'daoyuan.workshop.submit_draft').execute({
      expectedRevision: 4,
    }, invocation())).resolves.toMatchObject({ ok: true });

    expect(applyReleaseCommand.mock.calls).toEqual([
      [{ command: 'validate_draft', run: queuedRun }],
      [{
        command: 'submit_draft',
        outcome: { outcome: 'validation_pending', validation: { ...queuedRun, revision: 5 } },
      }],
    ]);
  });

  it('reloads the mounted release projection after starting validation', async () => {
    const { coordinator, load: releaseLoad } = coordinatorWithMountedSection(
      'release',
      { validationStatus: 'none' },
      { validationStatus: 'queued' },
    );
    const startValidation = vi.fn<WorkshopDraftToolApi['startValidation']>(
      async (_draftId, expectedRevision) => queuedValidationRun(expectedRevision + 1),
    );
    const tools = toolsForCoordinator(coordinator, { startValidation }, 'release');

    await expect(tool(tools, 'daoyuan.workshop.validate_draft').execute({
      expectedRevision: 3,
    }, invocation())).resolves.toMatchObject({
      schemaVersion: 1,
      ok: true,
      data: { revision: 4, status: 'queued' },
    });
    expect(startValidation).toHaveBeenCalledWith(draftId, 3);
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
        draftId,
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
        entryId,
        targetType: 'character',
      },
      apiName: 'convertEntry',
      apiResult: { revision: 4, changed: true },
      expectedInput: {
        draftId,
        expectedRevision: 3,
        entryId,
        targetType: 'character',
      },
    },
    {
      action: 'reorder',
      input: {
        action: 'reorder',
        expectedRevision: 3,
        worldbookOrder: [entryId],
        regexOrder: [],
      },
      apiName: 'reorderEntries',
      apiResult: { revision: 4, changed: true },
      expectedInput: {
        draftId,
        expectedRevision: 3,
        worldbookOrder: [entryId],
        regexOrder: [],
        // Without script editing, the current (empty) script order is kept.
        scriptOrder: [],
      },
    },
  ] as const)(
    'maps manage_entries $action to its existing command and entries reload',
    async ({ action, input, apiName, apiResult, expectedInput }) => {
      const { coordinator, load } = coordinatorWithMountedSection('entries', emptyEntries());
      const mutate = vi.fn(async () => apiResult);
      const tools = toolsForCoordinator(coordinator, { [apiName]: mutate } as Partial<WorkshopDraftToolApi>, 'entries');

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
      const { coordinator, load } = coordinatorWithMountedSection('entries', emptyEntries());
      const entryLoad = vi.fn(async () => ({ revision: 4, value: currentEntryValue }));
      const { section, onTargetRemoved } = mountCurrentEntry(coordinator, entryLoad);
      const importEntries = vi.fn<WorkshopDraftToolApi['importEntries']>(async () => ({
        revision: 4,
        changed: true,
      }));
      const { tools, binding } = createBoundTools(section, { coordinator, api: { importEntries } });
      const tavernJson = JSON.stringify({
        entries: { 7: { uid: 7, comment: '北境', content: '雪原传说' } },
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
        draftId,
        expectedRevision: 3,
        mode,
        entries: [expect.objectContaining({ type: 'worldbook' })],
      });
      expect(load).toHaveBeenCalledOnce();
      expect(entryLoad).not.toHaveBeenCalled();
      expect(onTargetRemoved).toHaveBeenCalledTimes(mode === 'replace' ? 1 : 0);
      expect(binding.active).toBe(mode === 'append');
    },
  );

  it('keeps a committed replacement import successful and reports the page cleanup that threw', async () => {
    vi.stubGlobal('window', {
      location: { origin: 'https://daoyuan.example', href: 'https://daoyuan.example/workshop/editor' },
    });
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    // The reporter also records the failure in the page console.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { coordinator } = coordinatorWithMountedSection('entries', emptyEntries());
      const { section, onTargetRemoved } = mountCurrentEntry(
        coordinator,
        vi.fn(async () => ({ revision: 4, value: currentEntryValue })),
      );
      onTargetRemoved.mockImplementation(() => { throw new Error('focus target detached'); });
      const importEntries = vi.fn<WorkshopDraftToolApi['importEntries']>(async () => ({ revision: 4, changed: true }));
      const { tools } = createBoundTools(section, { coordinator, api: { importEntries } });

      await expect(tool(tools, 'daoyuan.workshop.manage_entries').execute({
        action: 'import',
        expectedRevision: 3,
        mode: 'replace',
        tavernJson: JSON.stringify({ entries: { 7: { uid: 7, comment: '北境', content: '雪原传说' } } }),
      }, invocation())).resolves.toMatchObject({ ok: true, data: { action: 'import', revision: 4 } });
      await vi.waitFor(() => expect(reporter.reports.at(-1)?.failure).toMatchObject({
        subsystem: 'authoring',
        operation: 'clear_removed_draft_target',
      }));
    } finally {
      consoleError.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    {
      scenario: 'deleting an existing asset',
      input: { action: 'delete', expectedRevision: 3, assetId: illustration.assetId },
      apiName: 'deleteAsset',
      result: {},
      sections: [
        ['assets', [illustration], []],
        ['readme', '![配图](assets/illustration.webp)', ''],
        [`entry:${entryId}`, { assetId: illustration.assetId }, { assetId: null }],
        ['style:assets/theme.css', 'url("./illustration.webp")', ''],
        ['style-list', [{ path: 'assets/theme.css', byteLength: 20, order: 0 }], []],
      ],
    },
    {
      scenario: 'renaming an asset',
      input: {
        action: 'rename',
        expectedRevision: 3,
        assetId: illustration.assetId,
        path: 'assets/renamed.webp',
      },
      apiName: 'renameAsset',
      result: { path: 'assets/renamed.webp' },
      sections: [
        ['assets', [illustration], [{ ...illustration, path: 'assets/renamed.webp' }]],
        ['readme', '![配图](assets/illustration.webp)', '![配图](assets/renamed.webp)'],
        [`entry:${entryId}`, { path: illustration.path }, { path: 'assets/renamed.webp' }],
        ['style:assets/theme.css', 'url("./illustration.webp")', 'url("./renamed.webp")'],
        ['style-list', [{ path: 'assets/theme.css', byteLength: 26, order: 0 }], [{
          path: 'assets/theme.css',
          byteLength: 21,
          order: 0,
        }]],
      ],
    },
    {
      scenario: 'explicitly deleting the cover',
      input: { action: 'delete_cover', expectedRevision: 3, assetId: cover.assetId },
      apiName: 'deleteCover',
      result: { editorPath: expect.stringMatching(/\/basic$/u) },
      sections: [
        ['assets', [cover], []],
        ['readme', `![封面](${WORKSHOP_DYMOD_COVER_ASSET_PATH})`, ''],
        [`entry:${entryId}`, { assetId: cover.assetId }, { assetId: null }],
        ['style:assets/theme.css', `url("./${WORKSHOP_DYMOD_COVER_ASSET_PATH}")`, ''],
        ['style-list', [{ path: 'assets/theme.css', byteLength: 20, order: 0 }], [{
          path: 'assets/theme.css',
          byteLength: 0,
          order: 0,
        }]],
      ],
    },
  ] satisfies ReadonlyArray<{
    scenario: string;
    input: Record<string, unknown> & { action: string; assetId: string };
    apiName: 'deleteAsset' | 'renameAsset' | 'deleteCover';
    result: Record<string, unknown>;
    sections: readonly MountedSection[];
  }>)(
    'reloads every mounted asset-reference section after $scenario',
    async ({ input, apiName, result, sections }) => {
      const { action, ...command } = input;
      const { coordinator } = coordinatorWithMountedSections(sections);
      const mutate = vi.fn(async () => ({
        draftId,
        revision: 4,
        changed: true,
        payloadBytes: 0,
        assetId: input.assetId,
        ...('path' in input ? { path: input.path } : {}),
      }));
      const tools = toolsForCoordinator(coordinator, { [apiName]: mutate } as Partial<WorkshopDraftToolApi>, 'assets');

      await expect(tool(tools, 'daoyuan.workshop.manage_assets').execute(input, invocation()))
        .resolves.toMatchObject({
          schemaVersion: 1,
          ok: true,
          data: { action, assetId: input.assetId, revision: 4, ...result },
        });
      expect(mutate).toHaveBeenCalledWith({ draftId, ...command });
      for (const [sectionId, , refreshed] of sections) {
        expect(coordinator.getSectionSnapshot(sectionId)).toMatchObject({ value: refreshed, state: 'clean' });
      }
      expect(coordinator.getSnapshot().revision).toBe(4);
    },
  );

  it('invalidates a deleted mounted entry without reloading the removed slice', async () => {
    const { coordinator, load: listLoad } = coordinatorWithMountedSection('entries', emptyEntries());
    const entryLoad = vi.fn(async (): Promise<never> => {
      throw new Error('A deleted entry must not be reloaded');
    });
    const { section, onTargetRemoved } = mountCurrentEntry(coordinator, entryLoad);
    const deleteEntry = vi.fn(async ({ expectedRevision }: { expectedRevision: number }) => ({
      revision: expectedRevision + 1,
      changed: true,
    }));
    const { tools, binding } = createBoundTools(section, { coordinator, api: { deleteEntry } });

    const result = await tool(
      tools,
      'daoyuan.workshop.manage_entries',
    ).execute({
      action: 'delete',
      expectedRevision: 3,
      entryId,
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
    expect(entryLoad).not.toHaveBeenCalled();
    expect(listLoad).toHaveBeenCalledOnce();
    expect(onTargetRemoved).toHaveBeenCalledOnce();
    expect(binding.active).toBe(false);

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

const webMcpScriptId = 'entry_01890f00-0000-7000-8000-000000000020';
const webMcpRegexId = 'entry_01890f00-0000-7000-8000-000000000021';

function scriptToolsHarness(scriptEditingEnabled?: boolean) {
  const coordinator = draftCoordinator();
  const collection = {
    entries: [
      {
        entryId: webMcpRegexId,
        type: 'regex' as const,
        operation: 'add' as const,
        localId: '550e8400-e29b-41d4-a716-446655440000',
        label: 'Tidy',
        order: 0,
      },
      { entryId: webMcpScriptId, type: 'script' as const, operation: 'add' as const, localId: null, label: 'Round counter', order: 0 },
    ],
    worldbookOrder: [],
    regexOrder: [webMcpRegexId],
    scriptOrder: [webMcpScriptId],
  };
  const server = { revision: 3 };
  coordinator.register('entries', { revision: 3, value: collection }, {
    load: async () => ({ revision: server.revision, value: collection }),
    save: unchangedSave,
  });
  const bump = async ({ expectedRevision }: Readonly<{ expectedRevision: number }>) => {
    server.revision = expectedRevision + 1;
    return { revision: server.revision, changed: true };
  };
  const api = {
    createEntry: vi.fn(async (input: Readonly<{ expectedRevision: number }>) => ({
      ...await bump(input),
      entryId: webMcpScriptId,
    })),
    importEntries: vi.fn(bump),
    reorderEntries: vi.fn(bump),
    updateEntryMetadata: vi.fn(bump),
  };
  const tools = createTools({
    coordinator,
    getStructuralAnchor: () => 'entries',
    ...(scriptEditingEnabled === undefined ? {} : { scriptEditingEnabled }),
    api: api as unknown as Partial<WorkshopDraftToolApi>,
  });
  return { api, manage: tool(tools, 'daoyuan.workshop.manage_entries') };
}

const nativeScriptJson = JSON.stringify({
  type: 'script', name: 'Status bar', content: 'export const ready = true;',
});

describe('script entry WebMCP availability', () => {
  it.each([undefined, false])('hides script actions while script editing is unavailable (%s)', async (enabled) => {
    const { api, manage } = scriptToolsHarness(enabled);
    const contract = JSON.stringify(manage.inputSchema);
    expect(contract).not.toContain('"script"');
    expect(contract).not.toContain('scriptOrder');
    expect(manage.description).not.toContain('script');

    await expect(manage.execute({
      action: 'create', expectedRevision: 3, type: 'script', label: 'Round counter',
    }, invocation())).rejects.toThrow();
    expect(api.createEntry).not.toHaveBeenCalled();

    await expect(manage.execute({
      action: 'import', expectedRevision: 3, mode: 'append', tavernJson: nativeScriptJson,
    }, invocation())).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_TAVERN_IMPORT' } });
    expect(api.importEntries).not.toHaveBeenCalled();

    // Reordering other entries keeps the scripts where the author left them.
    await expect(manage.execute({
      action: 'reorder', expectedRevision: 3, worldbookOrder: [], regexOrder: [webMcpRegexId],
    }, invocation())).resolves.toMatchObject({ ok: true });
    expect(api.reorderEntries).toHaveBeenCalledWith(expect.objectContaining({
      regexOrder: [webMcpRegexId],
      scriptOrder: [webMcpScriptId],
    }));
  });

  it('offers script ordering and metadata, never script bodies, while script editing is available', async () => {
    const { api, manage } = scriptToolsHarness(true);
    const contract = JSON.stringify(manage.inputSchema);
    expect(contract).toContain('scriptOrder');
    expect(contract).toContain('update_metadata');

    await expect(manage.execute({
      action: 'create', expectedRevision: 3, type: 'script', label: 'Round counter',
    }, invocation())).rejects.toThrow();
    expect(api.createEntry).not.toHaveBeenCalled();

    await expect(manage.execute({
      action: 'import', expectedRevision: 3, mode: 'append', tavernJson: nativeScriptJson,
    }, invocation())).resolves.toMatchObject({ ok: false, error: { code: 'ENTRY_CONTENT_RESOURCE_REQUIRED' } });
    expect(api.importEntries).not.toHaveBeenCalled();

    await expect(manage.execute({
      action: 'update_metadata', expectedRevision: 3, entryId: webMcpScriptId, name: 'Rounds', enabled: true,
    }, invocation())).resolves.toMatchObject({ ok: true, data: { entryId: webMcpScriptId, revision: 4 } });
    expect(api.updateEntryMetadata).toHaveBeenCalledWith({
      draftId, entryId: webMcpScriptId, expectedRevision: 3, name: 'Rounds', enabled: true,
    });
  });

  it('refuses script metadata changes while script editing is unavailable', async () => {
    const { api, manage } = scriptToolsHarness(false);
    await expect(manage.execute({
      action: 'update_metadata', expectedRevision: 3, entryId: webMcpScriptId, enabled: true,
    }, invocation())).resolves.toMatchObject({ ok: false, error: { code: 'SCRIPT_AUTHORING_UNAVAILABLE' } });
    await expect(manage.execute({
      action: 'update_metadata', expectedRevision: 3, entryId: webMcpRegexId, name: 'Tidier',
    }, invocation())).resolves.toMatchObject({ ok: true });
    expect(api.updateEntryMetadata).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      entryId: webMcpRegexId, name: 'Tidier',
    }));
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
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  const read = async () => ({ revision, value: structuredClone(value) });
  const save = async (next: typeof value, expectedRevision: number) => {
    if (expectedRevision !== revision) throw new Error('Unexpected stale write');
    value = structuredClone(next); revision += 1;
    return { revision, changed: true };
  };
  coordinator.register('opening-presets', { revision, value: structuredClone(value) }, { load: read, save });
  const api: Partial<WorkshopDraftToolApi> = {
    getOpeningPresets: async () => ({ draftId, revision, ...structuredClone(value) }),
    saveOpeningPresets: async (_draftId, expectedRevision, next) => ({ ...(await save(next, expectedRevision)), draftId, payloadBytes: 1024 }),
  };
  const tools = createTools({ coordinator, getStructuralAnchor: () => 'opening-presets', api });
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

  it('creates and reorders presets beside 64 others', async () => {
    const h = openingToolsHarness();
    const ids = Array.from({ length: 64 }, (_, index) => `entry_01890f00-0000-7000-8001-${String(index).padStart(12, '0')}`);
    await h.save({ openingPresets: Object.fromEntries(ids.map(id => [id, foxPreset])), openingPresetOrder: ids }, 3);
    h.coordinator.register('opening-presets', await h.read(), { load: h.read, save: h.save });
    const manage = tool(h.tools, 'daoyuan.workshop.manage_opening_presets');
    await expect(manage.execute({ action: 'create', expectedRevision: 4, value: foxPreset })).resolves.toMatchObject({ ok: true });
    const reversed = [...(await h.read()).value.openingPresetOrder].reverse();
    expect(reversed).toHaveLength(65);
    await expect(manage.execute({ action: 'reorder', expectedRevision: 5, openingPresetOrder: reversed })).resolves.toMatchObject({ ok: true });
    expect((await h.read()).value.openingPresetOrder).toEqual(reversed);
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
    const create = (api: Partial<WorkshopDraftToolApi>) => createTools({
      coordinator: h.coordinator, getStructuralAnchor: () => null, mutationToolsEnabled: false, api,
    });
    const inspect = tool(create(h.api), 'daoyuan.workshop.inspect_draft');
    await expect(inspect.execute({ view: 'opening_presets' })).resolves.toMatchObject({ ok: true, data: { source: 'server', presets: [{ entryId: openingId, displayName: '原有预设', scope: 'complete' }] } });
    await expect(inspect.execute({ view: 'opening_preset', entryId: openingId })).resolves.toMatchObject({ ok: true, data: { value: { ...foxPreset, displayName: '原有预设' } } });
    const stale = tool(create({ ...h.api, getOpeningPresets: async () => ({ ...(await h.api.getOpeningPresets!('')), revision: 4 }) }), 'daoyuan.workshop.inspect_draft');
    await expect(stale.execute({ view: 'opening_presets' })).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_RELOAD_REQUIRED' } });
  });
});

function dependencyToolsHarness(editable = true, rejection: WorkshopAuthoringEditorReadModelV1['rejection'] = null) {
  let revision = 3;
  let value = { dependencies: { 'daoyuan.regex.workshop_character_injection': '^5.3.0', 'dlc:daoyuan.example': '^1.0.0' }, conflicts: { 'dlc:daoyuan.other': '*' } } as { dependencies: Record<string, string>; conflicts: Record<string, string> };
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  const read = async () => ({ revision, value: structuredClone(value) });
  const save = async (next: typeof value, expectedRevision: number) => {
    if (revision !== expectedRevision) throw new Error('Unexpected stale write');
    value = structuredClone(next); revision += 1; return { revision, changed: true };
  };
  coordinator.register('relations', { revision, value: structuredClone(value) }, { load: read, save });
  const tools = createTools({
    coordinator, getStructuralAnchor: () => 'relations', mutationToolsEnabled: editable, editor: editor({ rejection }),
    api: {
      getRelationsSection: async () => ({ draftId, revision, ...structuredClone(value) }),
      saveRelationsSection: async (_draftId, expectedRevision, next) => save(next, expectedRevision),
      getDraftResolutionPreview: async () => ({ draftId, revision, version: { status: 'valid', value: '1.0.0' }, resolvable: true, compatibleCoreVersions: [], attempts: [], findings: [], replacements: { owners: [], issues: [] } }),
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

  it('names the unsaved sections a preview leaves out and saves none of them', async () => {
    const h = dependencyToolsHarness();
    const manage = tool(h.tools, 'daoyuan.workshop.manage_dependencies');
    await expect(manage.execute({ action: 'preview' })).resolves.toMatchObject({ ok: true, data: { unsavedSectionIds: [] } });
    const saved = await h.read();
    h.coordinator.update('relations', { ...saved.value, conflicts: {} });

    await expect(manage.execute({ action: 'preview' }))
      .resolves.toMatchObject({ ok: true, data: { revision: 3, unsavedSectionIds: ['relations'] } });
    expect(await h.read()).toEqual(saved);
  });

  it('points to earlier reviewer feedback without reading it as a resolver finding', async () => {
    const preview = (h: ReturnType<typeof dependencyToolsHarness>) => (
      tool(h.tools, 'daoyuan.workshop.manage_dependencies').execute({ action: 'preview' })
    );

    await expect(preview(dependencyToolsHarness())).resolves.toMatchObject({ data: { review: { previousFeedback: null } } });
    await expect(preview(dependencyToolsHarness(false, { reason: 'Declared conflict', feedback: [] }))).resolves.toMatchObject({
      data: { resolvable: true, findings: [], review: { previousFeedback: expect.stringContaining('view=submission') } },
    });
  });

  it('rejects invalid dependency IDs, invalid ranges and stale revisions', async () => {
    const h = dependencyToolsHarness();
    const manage = tool(h.tools, 'daoyuan.workshop.manage_dependencies');
    await expect(manage.execute({ action: 'set', expectedRevision: 3, targetId: {}, range: '*' })).rejects.toThrow();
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
