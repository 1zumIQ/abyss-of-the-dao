/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { PanelActions } from './PanelActions';

const createPreview = (undoDepth: number) => createPreviewContextFixture({ undoDepth });

describe('PanelActions', () => {
  it('offers one-step undo and all-change reset through separate actions', () => {
    const preview = createPreview(3);
    render(
      <PanelActions
        onRepairFeedback={vi.fn()}
        preview={preview}
      />,
    );

    const undo = screen.getByRole('button', { name: "Undo adjustment; 3 undo steps available" });
    const reset = screen.getByRole('button', { name: "Reset all adjustments; 3 changes" });

    fireEvent.click(undo);
    fireEvent.click(reset);

    expect(preview.actions.undo).toHaveBeenCalledOnce();
    expect(preview.actions.resetChanges).toHaveBeenCalledOnce();
  });

  it('disables both history actions while the preview is busy', () => {
    render(
      <PanelActions
        busy
        onRepairFeedback={vi.fn()}
        preview={createPreview(2)}
      />,
    );

    expect(screen.getByRole('button', { name: "Undo adjustment; 2 undo steps available" }))
      .toBeDisabled();
    expect(screen.getByRole('button', { name: "Reset all adjustments; 2 changes" }))
      .toBeDisabled();
  });

  it('hides both history actions when there are no local changes', () => {
    render(
      <PanelActions
        onRepairFeedback={vi.fn()}
        preview={createPreview(0)}
      />,
    );

    expect(screen.queryByRole('region', { name: "Preview actions" }))
      .not.toBeInTheDocument();
  });

});
