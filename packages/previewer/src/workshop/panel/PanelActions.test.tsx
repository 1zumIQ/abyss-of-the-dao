/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { PanelActions } from './PanelActions';

const t = (key: keyof typeof localPreviewMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewMessages, 'en', key, parameters)
);

/** Three steps can change two items, as switching one of them twice does. */
const createPreview = (undoDepth: number, changedNodes = undoDepth) => {
  const projection = createEmptyLocalPreviewProjectionV1();
  return createPreviewContextFixture({
    undoDepth,
    projection: { ...projection, diff: { ...projection.diff, summary: { hasChanges: changedNodes > 0, changedNodes, changedEntries: changedNodes } } },
  });
};
const undoName = (steps: number) => t('undo_adjustment_value_undo_steps_available', { value1: steps });
const resetName = (changes: number) => t('reset_all_adjustments_value_changes', { value1: changes });

describe('PanelActions', () => {
  it('counts steps on undo and changed items on the full reset', () => {
    const preview = createPreview(3, 2);
    render(<PanelActions onRepairFeedback={vi.fn()} preview={preview} />);

    fireEvent.click(screen.getByRole('button', { name: undoName(3) }));
    fireEvent.click(screen.getByRole('button', { name: resetName(2) }));

    expect(preview.actions.undo).toHaveBeenCalledOnce();
    expect(preview.actions.resetChanges).toHaveBeenCalledOnce();
  });

  it('disables both history actions while the preview is busy', () => {
    render(<PanelActions busy onRepairFeedback={vi.fn()} preview={createPreview(2)} />);

    expect(screen.getByRole('button', { name: undoName(2) })).toBeDisabled();
    expect(screen.getByRole('button', { name: resetName(2) })).toBeDisabled();
  });

  it('hides both history actions when there are no local changes', () => {
    render(<PanelActions onRepairFeedback={vi.fn()} preview={createPreview(0)} />);

    expect(screen.queryByRole('region', { name: t('preview_actions') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
