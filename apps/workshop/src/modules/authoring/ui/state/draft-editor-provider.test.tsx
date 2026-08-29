// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1 } from '@/modules/authoring/domain';

import {
  DraftEditorProvider,
  type DraftSectionController,
  useDraftEditorLifecycle,
  useDraftCoordinatorSelector,
  useDraftCoordinatorSnapshot,
  useDraftSection,
} from './draft-editor-provider';
import type { DraftSectionAdapter } from './draft-mutation-coordinator';

type Value = Readonly<{ text: string }>;

const api = vi.hoisted(() => ({ getEditorShell: vi.fn() }));

vi.mock('../api/editor-shell', () => ({ getEditorShell: api.getEditorShell }));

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
      revision: 1,
      displayName: '当前标题',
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
      canCreateRejectedRevision: false,
      canCreateNextVersion: false,
      canViewPrivateAssets: true,
    },
    ...overrides,
  };
}

function EditorLifecycleProbe() {
  const { editor: current } = useDraftEditorLifecycle();
  return <output>{current.stage}:{String(current.draft.frozen)}:{current.draft.displayName}</output>;
}

const adapters: Readonly<Record<string, DraftSectionAdapter<Value>>> = {
  basic: {
    load: async () => ({ revision: 1, value: { text: 'basic' } }),
    save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
  },
  readme: {
    load: async () => ({ revision: 1, value: { text: 'readme' } }),
    save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
  },
};

function SectionProbe({
  controllerIdentities,
  onRender,
  sectionId,
}: Readonly<{
  controllerIdentities: DraftSectionController<Value>[];
  onRender: () => void;
  sectionId: 'basic' | 'readme';
}>) {
  const controller = useDraftSection(sectionId, {
    revision: 1,
    value: { text: sectionId },
  }, adapters[sectionId]!);
  onRender();
  useEffect(() => {
    controllerIdentities.push(controller);
  }, [controller, controllerIdentities]);

  return (
    <button
      type="button"
      onClick={() => controller.update({ text: `${sectionId}-changed` })}
    >
      {sectionId}:{controller.snapshot.value.text}
    </button>
  );
}

function RevisionProbe({ onRender }: Readonly<{ onRender: () => void }>) {
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  onRender();
  return <output>revision:{revision}</output>;
}

function WholeStoreProbe({ onRender }: Readonly<{ onRender: () => void }>) {
  useDraftCoordinatorSnapshot();
  onRender();
  return null;
}

function DirtyPrimitiveProbe({ onRender }: Readonly<{ onRender: () => void }>) {
  const dirty = useDraftCoordinatorSelector((snapshot) => {
    const section = snapshot.sections.basic;
    return section !== undefined
      && section.generation !== section.savedGeneration;
  });
  onRender();
  return <output data-testid="basic-dirty">{String(dirty)}</output>;
}

describe('DraftEditorProvider section subscriptions', () => {
  it('refreshes the single editor lifecycle owner when the window regains focus', async () => {
    const initial = editor();
    api.getEditorShell.mockResolvedValue(editor({
      stage: 'rejected',
      draft: {
        ...initial.draft,
        displayName: '审核后的标题',
        frozen: true,
      },
      permissions: {
        ...initial.permissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
      },
    }));
    render(
      <DraftEditorProvider
        draftId={initial.draft.draftId}
        editor={initial}
        revision={initial.draft.revision}
      >
        <EditorLifecycleProbe />
      </DraftEditorProvider>,
    );

    expect(screen.getByText('draft:false:当前标题')).toBeVisible();
    window.dispatchEvent(new Event('focus'));

    await waitFor(() => {
      expect(screen.getByText('rejected:true:审核后的标题')).toBeVisible();
    });
    expect(api.getEditorShell).toHaveBeenCalledWith(initial.draft.draftId);
  });

  it('polls only while publication is transient and stops after a stable stage', async () => {
    vi.useFakeTimers();
    try {
      const initial = editor({ stage: 'approved' });
      api.getEditorShell.mockReset();
      api.getEditorShell.mockResolvedValue(editor({ stage: 'published' }));
      render(
        <DraftEditorProvider
          draftId={initial.draft.draftId}
          editor={initial}
          revision={initial.draft.revision}
        >
          <EditorLifecycleProbe />
        </DraftEditorProvider>,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(screen.getByText('published:false:当前标题')).toBeVisible();
      expect(api.getEditorShell).toHaveBeenCalledOnce();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(api.getEditorShell).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps controller identity stable and does not render an unrelated editor', async () => {
    const basicRenders = vi.fn();
    const readmeRenders = vi.fn();
    const basicControllers: DraftSectionController<Value>[] = [];
    const readmeControllers: DraftSectionController<Value>[] = [];
    const revisionRenders = vi.fn();

    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <SectionProbe
          sectionId="basic"
          onRender={basicRenders}
          controllerIdentities={basicControllers}
        />
        <SectionProbe
          sectionId="readme"
          onRender={readmeRenders}
          controllerIdentities={readmeControllers}
        />
        <RevisionProbe onRender={revisionRenders} />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);
    const readmeRenderBaseline = readmeRenders.mock.calls.length;
    const revisionRenderBaseline = revisionRenders.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'basic:basic' }));

    expect(screen.getByRole('button', { name: 'basic:basic-changed' })).toBeVisible();
    expect(readmeRenders).toHaveBeenCalledTimes(readmeRenderBaseline);
    expect(revisionRenders).toHaveBeenCalledTimes(revisionRenderBaseline);
    expect(new Set(basicControllers)).toHaveLength(1);
    expect(new Set(readmeControllers)).toHaveLength(1);
  });

  it('budgets unrelated editor renders at zero across a 20-input burst', async () => {
    const basicRenders = vi.fn();
    const readmeRenders = vi.fn();
    const wholeStoreRenders = vi.fn();
    const dirtyPrimitiveRenders = vi.fn();

    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <SectionProbe
          sectionId="basic"
          onRender={basicRenders}
          controllerIdentities={[]}
        />
        <SectionProbe
          sectionId="readme"
          onRender={readmeRenders}
          controllerIdentities={[]}
        />
        <WholeStoreProbe onRender={wholeStoreRenders} />
        <DirtyPrimitiveProbe onRender={dirtyPrimitiveRenders} />
      </DraftEditorProvider>,
    );
    await act(async () => undefined);
    const readmeRenderBaseline = readmeRenders.mock.calls.length;
    const wholeStoreRenderBaseline = wholeStoreRenders.mock.calls.length;
    const dirtyPrimitiveRenderBaseline = dirtyPrimitiveRenders.mock.calls.length;
    const basic = screen.getByRole('button', { name: 'basic:basic' });

    for (let input = 0; input < 20; input += 1) {
      fireEvent.click(basic);
    }

    expect(wholeStoreRenders.mock.calls.length - wholeStoreRenderBaseline).toBe(20);
    expect(
      dirtyPrimitiveRenders.mock.calls.length - dirtyPrimitiveRenderBaseline,
    ).toBe(1);
    expect(readmeRenders.mock.calls.length - readmeRenderBaseline).toBe(0);
    expect(screen.getByTestId('basic-dirty')).toHaveTextContent('true');
  });

});
