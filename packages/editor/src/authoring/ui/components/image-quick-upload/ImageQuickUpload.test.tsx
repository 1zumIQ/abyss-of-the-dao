/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { ImageQuickUpload } from './ImageQuickUpload';
import { recordImageUploadFailureStep } from '../../api/image-upload-step';
import { WorkshopAuthoringApiError } from '../../failures';

describe('ImageQuickUpload feedback', () => {
  it('updates a retained upload failure when the locale changes without retrying the upload', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockRejectedValue(new WorkshopAuthoringApiError(
      410, 'UPLOAD_INTENT_EXPIRED', 'private upload diagnostic',
    ));
    const view = render(<LocaleProvider initialLocale="en"><ImageQuickUpload
      ariaLabel="Cover upload" pickerAriaLabel="Select cover" disabled={false} onUpload={onUpload}
    /></LocaleProvider>);
    try {
      fireEvent.drop(screen.getByRole('button', { name: 'Select cover' }), {
        dataTransfer: { files: [new File(['image'], 'cover.png', { type: 'image/png' })] },
      });
      await user.click(screen.getByRole('button', { name: 'Upload' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/expired/u);
      act(() => { setClientLocale('zh'); });
      expect(screen.getByRole('alert')).toHaveTextContent(/上传已过期/u);
      expect(screen.getByRole('alert')).not.toHaveTextContent('private upload diagnostic');
      expect(onUpload).toHaveBeenCalledOnce();
    } finally {
      view.unmount();
      setClientLocale('en');
    }
  });

  it('keeps a failed file available for retry and exposes the complete failure', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockRejectedValueOnce(new Error('private exception prose')).mockResolvedValue(undefined);
    render(<ImageQuickUpload ariaLabel="Cover upload" pickerAriaLabel="Select cover" disabled={false} onUpload={onUpload} />);
    const file = new File(['image'], 'cover.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: 'Select cover' }), { dataTransfer: { files: [file] } });
    await user.click(screen.getByRole('button', { name: "Upload" }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Image upload failed"));
    await user.click(screen.getByRole('button', { name: "View Cover upload error" }));
    expect(screen.getByRole('dialog', { name: 'Cover upload error' })).not.toHaveTextContent('private exception prose');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: "Upload" }));
    await waitFor(() => expect(screen.getByRole('button', { name: "Upload" })).toBeDisabled());
    expect(onUpload).toHaveBeenCalledTimes(2);
    expect(onUpload.mock.calls[1]?.[0]).toBe(file);
    expect(screen.queryByRole('button', { name: "View Cover upload error" })).not.toBeInTheDocument();
  });

  it('names the upload request that failed in the copyable diagnostics', async () => {
    const user = userEvent.setup();
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    const rejection = new WorkshopAuthoringApiError(413, 'SOURCE_SIZE_EXCEEDED', 'The image is too large.', failureId);
    const onUpload = vi.fn(() => recordImageUploadFailureStep('normalize_image_upload', () => Promise.reject(rejection)));
    render(<ImageQuickUpload ariaLabel="Cover upload" pickerAriaLabel="Select cover" disabled={false} onUpload={onUpload} />);
    fireEvent.drop(screen.getByRole('button', { name: 'Select cover' }), {
      dataTransfer: { files: [new File(['image'], 'cover.png', { type: 'image/png' })] },
    });
    await user.click(screen.getByRole('button', { name: "Upload" }));
    await user.click(await screen.findByRole('button', { name: "View Cover upload error" }));
    const dialog = screen.getByRole('dialog', { name: 'Cover upload error' });
    await user.click(within(dialog).getByText('Diagnostics'));
    const report = within(dialog).getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report).toHaveTextContent('Operation：normalize_image_upload');
    expect(report).toHaveTextContent('Outcome：rejected');
    expect(report).toHaveTextContent('HTTP status: 413');
  });
});

describe('ImageQuickUpload dialog', () => {
  it('keeps the picker off the page and closes the dialog only after upload succeeds', async () => {
    const user = userEvent.setup();
    let finishUpload!: () => void;
    const onUpload = vi.fn(() => new Promise<void>((resolve) => { finishUpload = resolve; }));
    render(
      <ImageQuickUpload
        ariaLabel="Cover upload"
        pickerAriaLabel="Select cover"
        dialogDescription="Shown at 16:9."
        disabled={false}
        onUpload={onUpload}
        presentation="dialog"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Select cover' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    const dialog = screen.getByRole('dialog', { name: 'Cover upload' });
    expect(dialog).toHaveAccessibleDescription('Shown at 16:9.');
    const file = new File(['image'], 'cover.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: 'Select cover' }), {
      dataTransfer: { files: [file] },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    await user.keyboard('{Escape}');
    expect(dialog).toBeVisible();
    finishUpload();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cover upload' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Upload' })).toHaveFocus();
    expect(onUpload).toHaveBeenCalledWith(file, expect.any(Function));
  });

  it('restores focus to the Upload button when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    render(
      <ImageQuickUpload
        ariaLabel="Cover upload"
        pickerAriaLabel="Select cover"
        dialogDescription="Shown at 16:9."
        disabled={false}
        onUpload={vi.fn()}
        presentation="dialog"
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Upload' });
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Cover upload' })).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cover upload' })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
