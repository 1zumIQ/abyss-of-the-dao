/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createPreviewContextFixture } from '#test/local-preview-context';
import { WorkshopPreviewActions } from './WorkshopPreviewActions';

const createPreview = (undoDepth: number) => createPreviewContextFixture({ undoDepth });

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

});
