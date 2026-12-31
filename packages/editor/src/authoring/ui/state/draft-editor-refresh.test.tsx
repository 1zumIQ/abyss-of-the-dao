// @vitest-environment jsdom

import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { DraftEditorProvider, useDraftCoordinator, useDraftEditorLifecycle } from './draft-editor-provider';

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
  validationUnavailable: false,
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

const failureId = '01890f00-0000-7000-8000-0000000000aa';
const clock = installEffectTestClock();

function renderEditor() {
  return renderHook(() => useDraftEditorLifecycle(), {
    wrapper: ({ children }) => (
      <clock.Provider>
        <DraftEditorProvider
          draftId={initial.draft.draftId}
          editor={initial}
          revision={initial.draft.revision}
        >
          {children}
        </DraftEditorProvider>
      </clock.Provider>
    ),
  });
}

const editorPath = `/workshop/api/drafts/${initial.draft.draftId}/editor`;

/** Moves the clock a poll interval at a time, letting each read answer before the next. */
async function advance(milliseconds: number) {
  for (let elapsed = 0; elapsed < milliseconds; elapsed += 5_000) {
    await clock.advance(Math.min(5_000, milliseconds - elapsed));
  }
}

describe('draft editor automatic HTTP refresh', () => {
  const requests: string[] = [];
  let visibility: DocumentVisibilityState;
  let online: boolean;
  let responseEditor: WorkshopAuthoringEditorReadModelV1;

  beforeEach(() => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders only what shows the editor when a read answers', async () => {
    let sectionRenders = 0;
    function Section() {
      useDraftCoordinator();
      sectionRenders += 1;
      return null;
    }
    function Title() {
      return <h1>{useDraftEditorLifecycle().editor.draft.displayName}</h1>;
    }
    render(
      <clock.Provider>
        <DraftEditorProvider draftId={initial.draft.draftId} editor={initial} revision={initial.draft.revision}>
          <Title />
          <Section />
        </DraftEditorProvider>
      </clock.Provider>,
    );
    const mounted = sectionRenders;
    responseEditor = { ...initial, draft: { ...initial.draft, displayName: '新标题' } };
    act(() => { window.dispatchEvent(new Event('focus')); });

    expect(await screen.findByRole('heading', { name: '新标题' })).toBeInTheDocument();
    expect(sectionRenders).toBe(mounted);
  });

  // Every five seconds while publishing is the editor endpoint's foreground load contract.
  it('keeps the existing foreground publication polling cadence', async () => {
    const { result } = renderEditor();

    await advance(60_000);

    expect(requests).toEqual(Array.from({ length: 12 }, () => editorPath));
    expect(result.current.editor.stage).toBe('publishing');
  });

  it('reads five seconds after the previous read answered', async () => {
    renderEditor();
    const counts: number[] = [];

    for (const step of [4_999, 1, 4_999, 1]) {
      await clock.advance(step);
      counts.push(requests.length);
    }

    expect(counts).toEqual([0, 1, 1, 2]);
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

  describe('while publication status cannot be read', () => {
    beforeEach(() => { vi.stubGlobal('reportError', vi.fn()); });

    function failReads() {
      vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
        requests.push(String(input));
        return Response.json(
          { schemaVersion: 1, error: { code: 'INTERNAL_ERROR', message: 'unavailable' } },
          { status: 503, headers: { [FAILURE_ID_HEADER]: failureId } },
        );
      });
    }

    it('says so after the reads keep failing, and stops once one answers', async () => {
      const { result } = renderEditor();
      const read = globalThis.fetch;
      failReads();

      await advance(5_000);
      expect(result.current.publicationReadFailure).toBeNull();
      await advance(120_000);
      expect(result.current.publicationReadFailure).toMatchObject({ error: { status: 503, failureId } });
      expect(result.current.editor.stage).toBe('publishing');

      vi.stubGlobal('fetch', read);
      await act(async () => { result.current.retryPublicationRead(); });
      await clock.advance(1);
      expect(result.current.publicationReadFailure).toBeNull();
      expect(requests.every((path) => path === editorPath)).toBe(true);
    });

    it('says at once that another draft was returned', async () => {
      const { result } = renderEditor();
      responseEditor = { ...initial, draft: { ...initial.draft, draftId: '01890f00-0000-7000-8000-0000000000ff' } };

      await advance(5_000);

      expect(result.current.publicationReadFailure).toMatchObject({ error: { code: 'DRAFT_IDENTITY_MISMATCH' } });
      expect(result.current.editor.draft.draftId).toBe(initial.draft.draftId);
    });
  });

  it.each([
    { answer: 'succeeds', superseded: 200, latest: 403 },
    { answer: 'fails', superseded: 403, latest: 200 },
  ])('keeps the latest read status when a superseded poll $answer', async ({ superseded, latest }) => {
    vi.stubGlobal('reportError', vi.fn());
    const answers: Array<(status: number) => void> = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => {
      answers.push((status) => {
        resolve(status === 200
          ? Response.json({ schemaVersion: 1, data: initial })
          : Response.json({ schemaVersion: 1, error: { code: 'PERMISSION_DENIED', message: 'denied' } }, { status }));
      });
    }));
    const { result } = renderEditor();
    const expectLatestStatus = () => {
      if (latest === 200) expect(result.current.publicationReadFailure).toBeNull();
      else expect(result.current.publicationReadFailure).toMatchObject({ error: { status: latest } });
    };

    await clock.advance(5_000);
    act(() => { result.current.replaceEditor(initial); });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(answers).toHaveLength(2);
    await act(async () => { answers[1]!(latest); });
    await clock.advance(1);
    expectLatestStatus();

    await act(async () => { answers[0]!(superseded); });
    await clock.advance(1);
    expectLatestStatus();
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
    });
    await advance(60_000);

    expect(requests).toHaveLength(0);
  });
});
