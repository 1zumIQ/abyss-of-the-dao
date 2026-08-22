/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('lucide-react', async () => {
  const { createElement } = await import('react');
  return {
    RotateCcw: () => createElement('span', { 'data-testid': 'reset-icon' }),
    Undo2: () => createElement('span', { 'data-testid': 'undo-icon' }),
  };
});

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { createEmptyLocalPreviewProjectionV2 } from '@/modules/local-preview/ui/view-model';
import { workshopPreviewWorkerCurrentViewStateSchema } from '@/modules/local-preview/worker';

import { WorkshopPreviewActions } from './WorkshopPreviewActions';

function createPreview(undoDepth: number): WorkshopPreviewContextValue {
  return {
    actions: {
      activateTavernBridge: vi.fn(async () => undefined),
      start: vi.fn(async () => true),
      importCardFile: vi.fn(async () => true),
      importTavernSnapshot: vi.fn(async () => true),
      setPackageIntent: vi.fn(async () => true),
      repair: vi.fn(async () => 'unchanged' as const),
      undo: vi.fn(async () => true),
      resetChanges: vi.fn(async () => true),
      hydrateReleaseDocuments: vi.fn(async () => true),
      applyDirectSwitch: vi.fn(async () => true),
      installComponent: vi.fn(async () => true),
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
    registry: { status: 'available', source: 'current', error: null },
    state: workshopPreviewWorkerCurrentViewStateSchema.parse({
      analysis: { status: 'no-verdict', verdict: null, reason: 'pending-card-context' },
      readOnly: false,
      card: null,
      installedReleases: [],
      packageIntents: [],
      locks: 0,
      exclusions: 0,
      undoDepth,
      closure: null,
      transition: null,
      packageIntentDirection: null,
      projection: createEmptyLocalPreviewProjectionV2(),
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
    expect(within(undo).getByTestId('undo-icon')).toBeInTheDocument();
    expect(within(reset).getByTestId('reset-icon')).toBeInTheDocument();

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
});
