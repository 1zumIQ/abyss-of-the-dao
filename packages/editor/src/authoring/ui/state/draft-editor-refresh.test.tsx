// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { DraftEditorProvider, useDraftEditorLifecycle } from './draft-editor-provider';

const initial: WorkshopAuthoringEditorReadModelV1 = {
  package: {
    packageRecordId: '01890f00-0000-7000-8000-000000000001',
    packageId: 'mod:test',
    packageType: 'mod',
    slug: 'test_mod',
    removedAt: null,
  },
  stage: 'publishing',
  draft: {
    draftId: '01890f00-0000-7000-8000-000000000002',
    revision: 1,
    displayName: '测试作品',
    frozen: true,
    updatedAt: '2026-10-16T00:00:00.000Z',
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
    canEdit: false,
    canValidate: false,
    canSubmit: false,
    canDeletePackage: false,
    canCreateRejectedRevision: false,
    canCreateNextVersion: false,
    canViewPrivateAssets: true,
  },
};

function renderEditor() {
  return renderHook(() => useDraftEditorLifecycle(), {
    wrapper: ({ children }) => (
      <DraftEditorProvider
        draftId={initial.draft.draftId}
        editor={initial}
        revision={initial.draft.revision}
      >
        {children}
      </DraftEditorProvider>
    ),
  });
}

const editorPath = `/workshop/api/drafts/${initial.draft.draftId}/editor`;

async function advance(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

describe('draft editor automatic HTTP refresh', () => {
  const requests: string[] = [];
  let visibility: DocumentVisibilityState;
  let online: boolean;
  let responseEditor: WorkshopAuthoringEditorReadModelV1;

  beforeEach(() => {
    vi.useFakeTimers();
    requests.length = 0;
    visibility = 'visible';
    online = true;
    responseEditor = initial;
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      requests.push(String(input));
      return Response.json({ schemaVersion: 1, data: responseEditor });
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // Every five seconds while publishing is the editor endpoint's foreground load contract.
  it('keeps the existing foreground publication polling cadence', async () => {
    const { result } = renderEditor();

    await advance(60_000);

    expect(requests).toEqual(Array.from({ length: 12 }, () => editorPath));
    expect(result.current.editor.stage).toBe('publishing');
  });

  describe.each(['hidden', 'offline'] as const)('while %s', (paused) => {
    function pause() {
      if (paused === 'hidden') visibility = 'hidden';
      else online = false;
    }
    async function resume() {
      await act(async () => {
        visibility = 'visible';
        online = true;
        if (paused === 'hidden') document.dispatchEvent(new Event('visibilitychange'));
        else window.dispatchEvent(new Event('online'));
      });
    }

    it('makes no automatic reads, even on focus and connectivity events', async () => {
      renderEditor();
      pause();

      await advance(60_000);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('online'));
      });

      expect(requests).toHaveLength(0);
    });

    it('catches up with one read when active again', async () => {
      const { result } = renderEditor();
      pause();
      await advance(60_000);
      responseEditor = { ...initial, stage: 'published' };

      await resume();

      expect(requests).toHaveLength(1);
      expect(result.current.editor.stage).toBe('published');
    });

    it('stops polling after catching up to a stable stage', async () => {
      renderEditor();
      pause();
      await advance(60_000);
      responseEditor = { ...initial, stage: 'published' };
      await resume();

      await advance(60_000);

      expect(requests).toHaveLength(1);
    });
  });

  it('allows an explicit refresh while hidden', async () => {
    const { result } = renderEditor();
    visibility = 'hidden';
    responseEditor = { ...initial, stage: 'published' };

    await act(async () => {
      await result.current.refreshEditor(true);
    });

    expect(requests).toHaveLength(1);
    expect(result.current.editor.stage).toBe('published');
  });

  it('removes automatic refresh listeners and polling on unmount', async () => {
    const { unmount } = renderEditor();

    unmount();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(requests).toHaveLength(0);
  });
});
