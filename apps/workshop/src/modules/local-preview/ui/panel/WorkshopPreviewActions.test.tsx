/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { createEmptyLocalPreviewProjectionV3 } from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerCurrentViewStateSchema } from '@/modules/local-preview/worker';

import { WorkshopPreviewActions } from './WorkshopPreviewActions';

function createPreview(
  undoDepth: number,
  repairable = false,
): WorkshopPreviewContextValue {
  const reason = repairable
    ? 'resolution-incomplete' as const
    : 'pending-card-context' as const;
  return {
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      captureTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => 'unchanged' as const),
      undo: vi.fn(async () => true),
      resetChanges: vi.fn(async () => true),
      hydrateReleaseDocuments: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      selectComponent: vi.fn(async () => true),
      applyPackageContent: vi.fn(async () => true),
      prepareTavernApply: vi.fn(async () => null),
      applyTavernPrepared: vi.fn(async () => true),
      cancelTavernPrepared: vi.fn(async () => undefined),
    },
    localDetails: {
      loadNode: vi.fn(async () => { throw new Error('unused'); }),
      loadEntryContent: vi.fn(async () => { throw new Error('unused'); }),
    },
    actionError: null,
    revision: 1,
    tavern: {
      bridge: { status: 'unavailable' },
      operation: { status: 'idle' },
      snapshotAvailable: false,
    },
    registry: { status: 'available', source: 'current', error: null },
    state: workshopPreviewWorkerCurrentViewStateSchema.parse({
      analysis: { status: 'no-verdict', verdict: null, reason },
      readOnly: false,
      card: repairable ? {
        status: 'exact',
        coverage: 'partial',
        coreVersion: '5.2.0',
        managedEntries: {
          exact: 1,
          modified: 0,
          unverified: 0,
          ambiguous: 0,
          unmatched: 0,
        },
        diagnostics: [],
      } : null,
      undoDepth,
      closure: null,
      transition: null,
      packageIntentDirection: null,
      projection: {
        ...createEmptyLocalPreviewProjectionV3(reason),
        kind: repairable ? 'actual-only' : 'empty',
        capabilities: { repair: repairable, tavernApply: null },
      },
    }),
  };
}

describe('WorkshopPreviewActions', () => {
  it('offers one-step undo and all-change reset through separate actions', () => {
    const preview = createPreview(3);
    render(
      <WorkshopPreviewActions
        onRepairFeedback={vi.fn()}
        preview={preview}
      />,
    );

    const undo = screen.getByRole('button', { name: '撤销调整，可撤销 3 次' });
    const reset = screen.getByRole('button', { name: '重置全部调整，共 3 次' });

    fireEvent.click(undo);
    fireEvent.click(reset);

    expect(preview.actions.undo).toHaveBeenCalledOnce();
    expect(preview.actions.resetChanges).toHaveBeenCalledOnce();
  });

  it('disables both history actions while the preview is busy', () => {
    render(
      <WorkshopPreviewActions
        busy
        onRepairFeedback={vi.fn()}
        preview={createPreview(2)}
      />,
    );

    expect(screen.getByRole('button', { name: '撤销调整，可撤销 2 次' }))
      .toBeDisabled();
    expect(screen.getByRole('button', { name: '重置全部调整，共 2 次' }))
      .toBeDisabled();
  });

  it('hides both history actions when there are no local changes', () => {
    render(
      <WorkshopPreviewActions
        onRepairFeedback={vi.fn()}
        preview={createPreview(0)}
      />,
    );

    expect(screen.queryByRole('region', { name: '预览操作' }))
      .not.toBeInTheDocument();
  });

  it('runs automatic repair through its concise action', async () => {
    const preview = createPreview(0, true);
    const onRepairFeedback = vi.fn();
    render(
      <WorkshopPreviewActions
        onRepairFeedback={onRepairFeedback}
        preview={preview}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '自动处理' }));

    expect(preview.actions.repair).toHaveBeenCalledOnce();
    await waitFor(() => expect(onRepairFeedback).toHaveBeenCalledWith('unchanged'));
  });
});
