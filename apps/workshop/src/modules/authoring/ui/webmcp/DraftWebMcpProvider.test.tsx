// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type {
  WebMcpRegisterToolOptions,
  WebMcpTool,
} from '@daoyuan/webmcp/registration';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMemo, useState, type ReactNode } from 'react';

import type {
  WorkshopAuthoringBasicValueV1,
  WorkshopAuthoringEditorReadModelV1,
} from '@/modules/authoring/domain';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import {
  DraftEditorProvider,
  useAutosave,
  useDraftSection,
} from '../state';
import {
  DraftWebMcpProvider,
  useDraftWebMcpSectionPort,
  useDraftWebMcpStructuralAnchor,
} from './DraftWebMcpProvider';
import {
  workshopDraftWebMcpValueSchemas,
} from './draft-tool-contracts';
import type { WorkshopDraftToolApi } from './draft-tool-runtime';
import { OpeningPresetsWorkspace } from '../editor/opening-presets/OpeningPresetsWorkspace';
import type { WorkshopAuthoringOpeningPresetsReadModelV1 } from '@/modules/authoring/domain/editor-read-model';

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
      entryCount: 0,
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

function installModelContext(activeTools: Map<string, WebMcpTool>) {
  const listeners = new Set<() => void>();
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: {
      async registerTool(tool: WebMcpTool, { signal }: WebMcpRegisterToolOptions) {
        activeTools.set(tool.name, tool);
        for (const listener of listeners) listener();
        signal.addEventListener('abort', () => {
          if (activeTools.get(tool.name) === tool) activeTools.delete(tool.name);
        }, { once: true });
      },
    },
  });
  return async (...names: readonly string[]) => {
    while (!names.every((name) => activeTools.has(name))) {
      await new Promise<void>((resolve) => {
        const listener = () => {
          listeners.delete(listener);
          resolve();
        };
        listeners.add(listener);
      });
    }
  };
}

function ReleaseAnchor() {
  useDraftWebMcpStructuralAnchor('release');
  return null;
}

function LifecycleWebMcpProvider({
  api,
  children,
  coordinator,
}: Readonly<{
  api: Partial<WorkshopDraftToolApi>;
  children: ReactNode;
  coordinator: DraftMutationCoordinator;
}>) {
  const [currentEditor, setCurrentEditor] = useState(editor());
  return (
    <DraftWebMcpProvider
      coordinator={coordinator}
      editor={currentEditor}
      api={api}
      onSubmitted={() => setCurrentEditor((current) => ({
        ...current,
        stage: 'awaiting_review',
        draft: { ...current.draft, frozen: true },
        permissions: {
          ...current.permissions,
          canEdit: false,
          canValidate: false,
          canSubmit: false,
        },
      }))}
    >
      {children}
    </DraftWebMcpProvider>
  );
}

function BasicPort({ editable = true }: Readonly<{ editable?: boolean }>) {
  useDraftWebMcpSectionPort({
    sectionId: 'basic',
    target: { kind: 'basic', label: '基本信息' },
    valueSchema: workshopDraftWebMcpValueSchemas.basic,
    editable,
  });
  return null;
}

type BasicValue = WorkshopAuthoringBasicValueV1;

function BasicSectionProbe({
  editable = true,
  save,
}: Readonly<{
  editable?: boolean;
  save: (value: BasicValue, revision: number) => Promise<Readonly<{
    revision: number;
    changed: boolean;
  }>>;
}>) {
  const adapter = useMemo(() => ({
    load: async () => ({
      revision: 3,
      value: {
        version: '1.0.0',
        displayName: '初始标题',
        summary: '初始简介',
        tags: ['story' as const],
      },
    }),
    save,
  }), [save]);
  const controller = useDraftSection<BasicValue>('basic', {
    revision: 3,
    value: {
      version: '1.0.0',
      displayName: '初始标题',
      summary: '初始简介',
      tags: ['story' as const],
    },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'basic',
    target: { kind: 'basic', label: '基本信息' },
    valueSchema: workshopDraftWebMcpValueSchemas.basic,
    editable,
  });
  return (
    <button
      type="button"
      onClick={() => controller.update({
        ...controller.snapshot.value,
        displayName: '尚未自动保存',
      })}
    >
      {controller.snapshot.value.displayName}
    </button>
  );
}

function StyleSectionProbe({ path }: Readonly<{ path: string }>) {
  const adapter = useMemo(() => ({
    load: async () => ({ revision: 3, value: `/* ${path} */` }),
    save: async (_value: string, revision: number) => ({ revision, changed: false }),
  }), [path]);
  const controller = useDraftSection(`style:${path}`, {
    revision: 3,
    value: `/* ${path} */`,
  }, adapter);
  useDraftWebMcpSectionPort({
    sectionId: `style:${path}`,
    target: { kind: 'style', identity: path, label: path },
    valueSchema: workshopDraftWebMcpValueSchemas.style,
    editable: true,
  });
  return <span>{path}:{controller.snapshot.value}</span>;
}

function ReleaseSectionProbe() {
  const adapter = useMemo(() => ({
    load: async () => ({ revision: 3, value: { stage: 'draft' } }),
    save: async (_value: { stage: string }, revision: number) => ({
      revision,
      changed: false,
    }),
  }), []);
  useDraftSection('release', {
    revision: 3,
    value: { stage: 'draft' },
  }, adapter);
  useDraftWebMcpStructuralAnchor('release');
  return null;
}

function registerSection(
  coordinator: DraftMutationCoordinator,
  sectionId: string,
  value: unknown,
) {
  coordinator.register(sectionId, { revision: 3, value }, {
    load: async () => ({ revision: coordinator.getSnapshot().revision, value }),
    save: async (_next, revision) => ({ revision, changed: false }),
  });
}

function crossWindowSignal(): AbortSignal {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  try {
    // Vitest retains Node's AbortSignal; compare two browser realms instead.
    vi.stubGlobal('AbortSignal', Reflect.get(frame.contentWindow!, 'AbortSignal'));
    const childFrame = frame.contentDocument!.createElement('iframe');
    frame.contentDocument!.body.appendChild(childFrame);
    const WindowAbortController: typeof AbortController = Reflect.get(childFrame.contentWindow!, 'AbortController');
    const signal = new WindowAbortController().signal;
    expect(Object.getPrototypeOf(signal) === AbortSignal.prototype).toBe(false);
    return signal;
  } finally {
    frame.remove();
  }
}

describe('DraftWebMcpProvider', () => {
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(document, 'modelContext');
    vi.unstubAllGlobals();
  });

  it('creates an opening preset from its actual mounted page and displays the saved result', async () => {
    const activeTools = new Map<string, WebMcpTool>();
    const waitForTools = installModelContext(activeTools);
    const currentEditor = editor();
    let persisted: WorkshopAuthoringOpeningPresetsReadModelV1 = {
      draftId: currentEditor.draft.draftId, revision: 3, openingPresets: {}, openingPresetOrder: [],
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith('/opening-presets')) throw new Error(`Unexpected request: ${url}`);
      if (init?.method === 'PUT') {
        const command = JSON.parse(String(init.body));
        expect(command.schemaVersion).toBe(2);
        expect(command.data.expectedRevision).toBe(persisted.revision);
        persisted = { draftId: persisted.draftId, revision: persisted.revision + 1, openingPresets: command.data.openingPresets, openingPresetOrder: command.data.openingPresetOrder };
        return Response.json({ schemaVersion: 1, data: { draftId: persisted.draftId, revision: persisted.revision, changed: true, payloadBytes: 1024 } });
      }
      return Response.json({ schemaVersion: 1, data: persisted });
    }));
    render(
      <DraftEditorProvider draftId={persisted.draftId} revision={3} editor={currentEditor}>
        <OpeningPresetsWorkspace initial={persisted} editable source={{ packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '开局合集' }} />
      </DraftEditorProvider>,
    );
    await waitForTools('daoyuan.workshop.manage_opening_presets');
    expect(activeTools.has('daoyuan.workshop.read_current_section')).toBe(false);
    const preset = { displayName: '失忆的小琳狐', scope: 'complete', values: { mode: 'simple', protagonist: { name: '小琳狐' }, opening: { kind: 'fixed', text: '溪边传来金铃声。' } } };
    await act(async () => {
      await expect(activeTools.get('daoyuan.workshop.manage_opening_presets')!.execute({ action: 'create', expectedRevision: 3, value: preset }))
        .resolves.toMatchObject({ ok: true, data: { revision: 4 } });
    });
    expect(screen.getByRole('textbox', { name: "Preset name" })).toHaveValue('失忆的小琳狐');
    expect(screen.getByRole('textbox', { name: "Name" })).toHaveValue('小琳狐');
    expect(Object.values(persisted.openingPresets)).toEqual([preset]);
    await expect(activeTools.get('daoyuan.workshop.inspect_draft')!.execute({ view: 'opening_preset', entryId: persisted.openingPresetOrder[0] }))
      .resolves.toMatchObject({ ok: true, data: { source: 'mounted', value: preset } });
  });

  it.each(['native', 'interaction-only shim', 'cross-window'] as const)(
    'reads local input and saves immediately through the real provider with a %s host', async (host) => {
      const activeTools = new Map<string, WebMcpTool>();
      const waitForTools = installModelContext(activeTools);
      const currentEditor = editor();
      const save = vi.fn(async (_value: BasicValue, revision: number) => ({
        revision: revision + 1,
        changed: true,
      }));

      render(
        <DraftEditorProvider
          draftId={currentEditor.draft.draftId}
          editor={currentEditor}
          revision={currentEditor.draft.revision}
        >
          <BasicSectionProbe save={save} />
        </DraftEditorProvider>,
      );

      await waitForTools(
        'daoyuan.workshop.read_current_section',
        'daoyuan.workshop.update_current_section',
      );
      const invocation = host === 'interaction-only shim'
        ? { requestUserInteraction: async () => undefined }
        : { signal: host === 'cross-window' ? crossWindowSignal() : new AbortController().signal };
      fireEvent.click(screen.getByRole('button', { name: '初始标题' }));
      const readTool = activeTools.get('daoyuan.workshop.read_current_section')!;
      const read = await readTool.execute({}, invocation);
      expect(read).toMatchObject({
        schemaVersion: 1,
        ok: true,
        data: {
          revision: 3,
          generation: 1,
          savedGeneration: 0,
          value: { displayName: '尚未自动保存', tags: ['story'] },
        },
      });
      const readData = (read as { data: {
        bindingToken: string;
        generation: number;
        revision: number;
      } }).data;

      await act(async () => {
        const updateTool = activeTools.get('daoyuan.workshop.update_current_section')!;
        await expect(updateTool.execute({
          bindingToken: readData.bindingToken,
          expectedGeneration: readData.generation,
          expectedRevision: readData.revision,
          value: {
            version: '1.0.0',
            displayName: 'Agent 标题',
            summary: 'Agent 简介',
            tags: ['story', 'utility'],
          },
        }, invocation)).resolves.toMatchObject({
          ok: true,
          data: { revision: 4, generation: 2, savedGeneration: 2, saveState: 'clean' },
        });
      });

      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith({
        version: '1.0.0',
        displayName: 'Agent 标题',
        summary: 'Agent 简介',
        tags: ['story', 'utility'],
      }, 3);
      expect(screen.getByRole('button', { name: 'Agent 标题' })).toBeVisible();
      await expect(readTool.execute({}, invocation))
        .resolves.toMatchObject({
          ok: true,
          data: { revision: 4, value: { displayName: 'Agent 标题' } },
        });
    },
  );

  it('is a no-op without document.modelContext and leaves the ordinary editor working', () => {
    const currentEditor = editor();
    const save = vi.fn(async (_value: BasicValue, revision: number) => ({
      revision,
      changed: false,
    }));
    render(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      >
        <BasicSectionProbe save={save} />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '初始标题' }));
    expect(screen.getByRole('button', { name: '尚未自动保存' })).toBeVisible();
    expect(save).not.toHaveBeenCalled();
  });

  it('invalidates an old selected-section binding before advertising the new one', async () => {
    const activeTools = new Map<string, WebMcpTool>();
    const waitForTools = installModelContext(activeTools);
    const currentEditor = editor();
    const view = render(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      >
        <StyleSectionProbe key="assets/one.css" path="assets/one.css" />
      </DraftEditorProvider>,
    );
    await waitForTools('daoyuan.workshop.read_current_section');
    const oldRead = activeTools.get('daoyuan.workshop.read_current_section')!;

    view.rerender(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      >
        <StyleSectionProbe key="assets/two.css" path="assets/two.css" />
      </DraftEditorProvider>,
    );

    await waitFor(async () => {
      const next = await activeTools.get('daoyuan.workshop.read_current_section')!
        .execute({}, { signal: new AbortController().signal });
      expect(next).toMatchObject({
        ok: true,
        data: { target: { kind: 'style', label: 'assets/two.css' } },
      });
    });
    await expect(oldRead.execute(
      {},
      { signal: new AbortController().signal },
    )).resolves.toMatchObject({
      ok: false,
      error: { code: 'CURRENT_SECTION_CHANGED' },
    });
  });

  it('rejects a structural call after its mounted anchor unmounts', async () => {
    const activeTools = new Map<string, WebMcpTool>();
    const waitForTools = installModelContext(activeTools);
    const currentEditor = editor();
    const view = render(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      >
        <ReleaseSectionProbe />
      </DraftEditorProvider>,
    );
    await waitForTools('daoyuan.workshop.manage_entries');
    const manageEntries = activeTools.get('daoyuan.workshop.manage_entries')!;

    view.rerender(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      />,
    );

    await expect(manageEntries.execute({
      action: 'create',
      expectedRevision: 3,
      type: 'worldbook',
      label: '新条目',
    }, { signal: new AbortController().signal })).resolves.toMatchObject({
      ok: false,
      error: { code: 'CURRENT_SECTION_CHANGED' },
    });
  });

  it('uses a mounted pseudo-section anchor and revokes every mutation tool after submit', async () => {
    const activeTools = new Map<string, WebMcpTool>();
    const waitForTools = installModelContext(activeTools);
    const currentEditor = editor();
    const coordinator = new DraftMutationCoordinator({
      draftId: currentEditor.draft.draftId,
      revision: 3,
    });
    const releaseLoad = vi.fn(async () => ({
      revision: coordinator.getSnapshot().revision,
      value: { stage: 'awaiting_review' },
    }));
    coordinator.register('release', {
      revision: 3,
      value: { stage: 'draft' },
    }, {
      load: releaseLoad,
      save: async (_value, revision) => ({ revision, changed: false }),
    });
    const submitDraftMock = vi.fn<WorkshopDraftToolApi['submitDraft']>(async () => ({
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
        validationRunId: 'validation_run_test',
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

    render(
      <LifecycleWebMcpProvider
        coordinator={coordinator}
        api={{ submitDraft: submitDraftMock }}
      >
        <ReleaseAnchor />
      </LifecycleWebMcpProvider>,
    );

    await waitForTools(
      'daoyuan.workshop.submit_draft',
      'daoyuan.workshop.manage_entries',
    );
    expect(activeTools.has('daoyuan.workshop.read_current_section')).toBe(false);

    await act(async () => {
      await activeTools.get('daoyuan.workshop.submit_draft')!.execute(
        { expectedRevision: 3 },
        { signal: new AbortController().signal },
      );
    });

    await waitFor(() => {
      expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.manage_entries')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.manage_opening_presets')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.manage_assets')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.validate_draft')).toBe(false);
    });
    expect(submitDraftMock).toHaveBeenCalledWith(currentEditor.draft.draftId, 3);
    expect(releaseLoad).toHaveBeenCalledOnce();
    expect([...activeTools.keys()]).toEqual([
      'daoyuan.workshop.read_authoring_guide',
      'daoyuan.workshop.inspect_draft',
      'daoyuan.workshop.search_registry_targets',
      'daoyuan.workshop.manage_dependencies',
      'daoyuan.wiki.search',
      'daoyuan.wiki.read',
    ]);
  });

  it('keeps current-section reads but advertises no mutation tools for a frozen Draft', async () => {
    const activeTools = new Map<string, WebMcpTool>();
    const waitForTools = installModelContext(activeTools);
    const frozenEditor = editor({
      draft: { ...editor().draft, frozen: true },
      stage: 'awaiting_review',
    });
    const coordinator = new DraftMutationCoordinator({
      draftId: frozenEditor.draft.draftId,
      revision: 3,
    });
    registerSection(coordinator, 'basic', {
      version: '1.0.0',
      displayName: '冻结草稿',
      summary: "Read-only",
      tags: ['story'],
    });

    render(
      <DraftWebMcpProvider coordinator={coordinator} editor={frozenEditor}>
        <BasicPort editable={false} />
      </DraftWebMcpProvider>,
    );

    await waitForTools('daoyuan.workshop.read_current_section');
    expect([...activeTools.values()].filter(({ annotations }) => (
      annotations?.readOnlyHint === false
    ))).toEqual([]);
    expect(activeTools.has('daoyuan.workshop.update_current_section')).toBe(false);
  });
});
