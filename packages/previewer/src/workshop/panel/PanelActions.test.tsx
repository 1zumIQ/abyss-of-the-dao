/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { PanelActions } from './PanelActions';

const t = (key: keyof typeof localPreviewMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewMessages, 'en', key, parameters)
);

const createPreview = (undoDepth: number) => createPreviewContextFixture({ undoDepth });
const undoName = (steps: number) => t('undo_adjustment_value_undo_steps_available', { value1: steps });
const resetName = (changes: number) => t('reset_all_adjustments_value_changes', { value1: changes });

describe('PanelActions', () => {
  it('offers one-step undo and all-change reset through separate actions', () => {
    const preview = createPreview(3);
    render(<PanelActions onRepairFeedback={vi.fn()} preview={preview} />);

    fireEvent.click(screen.getByRole('button', { name: undoName(3) }));
    fireEvent.click(screen.getByRole('button', { name: resetName(3) }));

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
