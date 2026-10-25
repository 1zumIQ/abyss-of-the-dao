// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain/editor-read-model';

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

function LifecycleProbe() {
  const { editor, refreshEditor } = useDraftEditorLifecycle();
  return (
    <>
      <output>{editor.stage}</output>
      <button type="button" onClick={() => void refreshEditor(true)}>refresh</button>
    </>
  );
}

function renderEditor() {
  return render(
    <DraftEditorProvider
      draftId={initial.draft.draftId}
      editor={initial}
      revision={initial.draft.revision}
    >
      <LifecycleProbe />
    </DraftEditorProvider>,
  );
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

  it('keeps the existing foreground publication polling cadence', async () => {
    renderEditor();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(requests).toEqual(Array.from(
      { length: 12 },
      () => `/workshop/api/drafts/${initial.draft.draftId}/editor`,
    ));
    expect(screen.getByRole('status')).toHaveTextContent('publishing');
  });

  it.each(['hidden', 'offline'] as const)(
    'pauses automatic reads while %s and catches up when active again',
    async (paused) => {
      renderEditor();
      if (paused === 'hidden') visibility = 'hidden';
      else online = false;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(requests).toHaveLength(0);

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('online'));
      });
      expect(requests).toHaveLength(0);

      responseEditor = { ...initial, stage: 'published' };
      await act(async () => {
        visibility = 'visible';
        online = true;
        if (paused === 'hidden') document.dispatchEvent(new Event('visibilitychange'));
        else window.dispatchEvent(new Event('online'));
      });
      expect(requests).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('published');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(requests).toHaveLength(1);
    },
  );

  it('allows explicit refresh while hidden and removes automatic listeners on unmount', async () => {
    const { unmount } = renderEditor();
    visibility = 'hidden';
    responseEditor = { ...initial, stage: 'published' };

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    });
    expect(requests).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('published');

    unmount();
    await act(async () => {
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(requests).toHaveLength(1);
  });
});
