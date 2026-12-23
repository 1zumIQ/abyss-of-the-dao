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
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import { translate } from '@daoyuan/i18n/core';
import { getProtagonistFields } from '@daoyuan/release-presentation/domain/opening-preset-fields';

import type {
  AuthoringDraftBasicValue,
} from '@daoyuan/domain/mod-content/draft';
import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringOpeningPresetsReadModelV1,
} from '@daoyuan/editor/authoring/domain';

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
import { messages as openingPresetMessages } from '../editor/opening-presets/messages';
import { OpeningPresetsWorkspace } from '../editor/opening-presets/OpeningPresetsWorkspace';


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
  children,
  coordinator,
}: Readonly<{
  children: ReactNode;
  coordinator: DraftMutationCoordinator;
}>) {
  const [currentEditor, setCurrentEditor] = useState(editor());
  return (
    <DraftWebMcpProvider
      coordinator={coordinator}
      editor={currentEditor}
      applyReleaseCommand={(result) => {
        if (result.command !== 'submit_draft' || result.outcome.outcome !== 'submitted') return;
        setCurrentEditor((current) => ({
          ...current,
          stage: 'awaiting_review',
          draft: { ...current.draft, frozen: true },
          permissions: {
            ...current.permissions,
            canEdit: false,
            canValidate: false,
            canSubmit: false,
          },
        }));
      }}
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

type BasicValue = AuthoringDraftBasicValue;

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

  describe('on the mounted opening presets page', () => {
    const preset = {
      displayName: '失忆的小琳狐',
      scope: 'complete',
      values: { mode: 'simple', protagonist: { name: '小琳狐' }, opening: { kind: 'fixed', text: '溪边传来金铃声。' } },
    };

    /** Mounts the real page over an in-memory opening presets endpoint. */
    async function mountOpeningPresets() {
      const activeTools = new Map<string, WebMcpTool>();
      const waitForTools = installModelContext(activeTools);
      const currentEditor = editor();
      const server = {
        persisted: {
          draftId: currentEditor.draft.draftId, revision: 3, openingPresets: {}, openingPresetOrder: [],
        } as WorkshopAuthoringOpeningPresetsReadModelV1,
        commands: [] as unknown[],
      };
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (!url.endsWith('/opening-presets')) throw new Error(`Unexpected request: ${url}`);
        if (init?.method === 'PUT') {
          const command = JSON.parse(String(init.body));
          server.commands.push(command);
          server.persisted = {
            draftId: server.persisted.draftId,
            revision: server.persisted.revision + 1,
            openingPresets: command.data.openingPresets,
            openingPresetOrder: command.data.openingPresetOrder,
          };
          return Response.json({ schemaVersion: 1, data: { draftId: server.persisted.draftId, revision: server.persisted.revision, changed: true, payloadBytes: 1024 } });
        }
        return Response.json({ schemaVersion: 1, data: server.persisted });
      }));
      render(
        <DraftEditorProvider draftId={server.persisted.draftId} revision={3} editor={currentEditor}>
          <TooltipProvider>
            <OpeningPresetsWorkspace initial={server.persisted} editable source={{ packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '开局合集' }} />
          </TooltipProvider>
        </DraftEditorProvider>,
      );
      await waitForTools('daoyuan.workshop.manage_opening_presets');
      return { activeTools, server };
    }

    async function createPreset(activeTools: Map<string, WebMcpTool>) {
      let result: unknown;
      await act(async () => {
        result = await activeTools.get('daoyuan.workshop.manage_opening_presets')!
          .execute({ action: 'create', expectedRevision: 3, value: preset });
      });
      return result;
    }

    it('advertises the opening presets tool instead of current-section tools', async () => {
      const { activeTools } = await mountOpeningPresets();

      expect(activeTools.has('daoyuan.workshop.read_current_section')).toBe(false);
    });

    it('creates a preset and shows it in the mounted form', async () => {
      const { activeTools } = await mountOpeningPresets();

      await expect(createPreset(activeTools)).resolves.toMatchObject({ ok: true, data: { revision: 4 } });

      expect(screen.getByRole('textbox', { name: translate(openingPresetMessages, 'en', 'presetName') }))
        .toHaveValue('失忆的小琳狐');
      expect(screen.getByRole('textbox', { name: getProtagonistFields('en').find(({ key }) => key === 'name')!.label }))
        .toHaveValue('小琳狐');
    });

    it('saves the created preset at the expected revision', async () => {
      const { activeTools, server } = await mountOpeningPresets();

      await createPreset(activeTools);

      expect(server.commands).toMatchObject([{ schemaVersion: 2, data: { expectedRevision: 3 } }]);
      expect(Object.values(server.persisted.openingPresets)).toEqual([preset]);
    });

    it('inspects the created preset from the mounted page', async () => {
      const { activeTools, server } = await mountOpeningPresets();
      await createPreset(activeTools);

      await expect(activeTools.get('daoyuan.workshop.inspect_draft')!
        .execute({ view: 'opening_preset', entryId: server.persisted.openingPresetOrder[0] }))
        .resolves.toMatchObject({ ok: true, data: { source: 'mounted', value: preset } });
    });
  });

  describe.each(['native', 'interaction-only shim', 'cross-window'] as const)('with a %s host', (host) => {
    const agentValue: BasicValue = {
      version: '1.0.0',
      displayName: 'Agent 标题',
      summary: 'Agent 简介',
      tags: ['story', 'utility'],
    };

    /** Mounts an autosaved basic section and types a change that is not yet saved. */
    async function mountWithLocalInput() {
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
      const read = await readTool.execute({}, invocation) as { data: {
        bindingToken: string;
        generation: number;
        revision: number;
      } };
      const update = async () => {
        let result: unknown;
        await act(async () => {
          result = await activeTools.get('daoyuan.workshop.update_current_section')!.execute({
            bindingToken: read.data.bindingToken,
            expectedGeneration: read.data.generation,
            expectedRevision: read.data.revision,
            value: agentValue,
          }, invocation);
        });
        return result;
      };
      return { read, readAgain: () => readTool.execute({}, invocation), save, update };
    }

    it('reads the local unsaved input', async () => {
      const { read } = await mountWithLocalInput();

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
    });

    it('saves an update immediately through the section', async () => {
      const { save, update } = await mountWithLocalInput();

      await expect(update()).resolves.toMatchObject({
        ok: true,
        data: { revision: 4, generation: 2, savedGeneration: 2, saveState: 'clean' },
      });

      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledWith(agentValue, 3);
    });

    it('shows the saved update in the section and in the next read', async () => {
      const { readAgain, update } = await mountWithLocalInput();

      await update();

      expect(screen.getByRole('button', { name: 'Agent 标题' })).toBeVisible();
      await expect(readAgain()).resolves.toMatchObject({
        ok: true,
        data: { revision: 4, value: { displayName: 'Agent 标题' } },
      });
    });
  });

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

  it('reports a tool the browser refuses and leaves the ordinary editor working', async () => {
    const refusal = new DOMException('duplicate tool', 'InvalidStateError');
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: { registerTool: async () => { throw refusal; } },
    });
    const currentEditor = editor();
    render(
      <DraftEditorProvider
        draftId={currentEditor.draft.draftId}
        editor={currentEditor}
        revision={currentEditor.draft.revision}
      >
        <BasicSectionProbe save={vi.fn()} />
      </DraftEditorProvider>,
    );

    await waitFor(() => expect(reportError).toHaveBeenCalledWith(expect.objectContaining({
      cause: expect.objectContaining({ cause: refusal }) as unknown,
    })));
    expect(screen.getByRole('button', { name: '初始标题' })).toBeEnabled();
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

  describe('submitting through a mounted pseudo-section anchor', () => {
    async function mountReleaseAnchor() {
      const activeTools = new Map<string, WebMcpTool>();
      const waitForTools = installModelContext(activeTools);
      const currentEditor = editor();
      const coordinator = new DraftMutationCoordinator({
        draftId: currentEditor.draft.draftId,
        revision: 3,
      });
      coordinator.register('release', {
        revision: 3,
        value: { stage: 'draft' },
      }, {
        load: async () => ({
          revision: coordinator.getSnapshot().revision,
          value: { stage: 'awaiting_review' },
        }),
        save: async (_value, revision) => ({ revision, changed: false }),
      });
      const submissions: unknown[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (!url.endsWith('/submissions') || init?.method !== 'POST') throw new Error(`Unexpected request: ${url}`);
        submissions.push(JSON.parse(String(init.body)).data);
        return Response.json({ schemaVersion: 1, data: {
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
            summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
            canSubmit: false,
          },
        } });
      }));
      render(
        <LifecycleWebMcpProvider coordinator={coordinator}>
          <ReleaseAnchor />
        </LifecycleWebMcpProvider>,
      );
      await waitForTools(
        'daoyuan.workshop.submit_draft',
        'daoyuan.workshop.manage_entries',
      );
      const submit = () => act(async () => {
        await activeTools.get('daoyuan.workshop.submit_draft')!.execute(
          { expectedRevision: 3 },
          { signal: new AbortController().signal },
        );
      });
      return { activeTools, coordinator, currentEditor, submissions, submit };
    }

    it('advertises structural tools without current-section tools', async () => {
      const { activeTools } = await mountReleaseAnchor();

      expect(activeTools.has('daoyuan.workshop.read_current_section')).toBe(false);
    });

    it('submits the draft at the expected revision and reloads the release section', async () => {
      const { coordinator, currentEditor, submissions, submit } = await mountReleaseAnchor();

      await submit();

      expect(submissions).toEqual([{ draftId: currentEditor.draft.draftId, expectedRevision: 3 }]);
      await waitFor(() => expect(coordinator.getSectionSnapshot('release')?.value).toEqual({ stage: 'awaiting_review' }));
    });

    it('revokes every mutation tool after the submission', async () => {
      const { activeTools, submit } = await mountReleaseAnchor();

      await submit();

      await waitFor(() => expect([...activeTools.keys()]).toEqual([
        'daoyuan.workshop.read_authoring_guide',
        'daoyuan.workshop.inspect_draft',
        'daoyuan.workshop.read_entry_source',
        'daoyuan.workshop.search_registry_targets',
        'daoyuan.workshop.manage_dependencies',
        'daoyuan.wiki.search',
        'daoyuan.wiki.read',
      ]));
    });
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
