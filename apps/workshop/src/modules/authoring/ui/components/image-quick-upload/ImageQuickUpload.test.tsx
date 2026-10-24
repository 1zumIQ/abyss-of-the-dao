/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ImageQuickUpload } from './ImageQuickUpload';
import { recordImageUploadFailureStep } from '../../api/image-upload-step';
import { WorkshopAuthoringApiError } from '../../failures';

vi.mock('../../api/request', () => ({
  presentWorkshopAuthoringFailure: (error: Error) => error.message,
}));

describe('ImageQuickUpload feedback', () => {
  it('keeps a failed file available for retry and exposes the complete failure', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockRejectedValueOnce(new Error('Image upload failed. Try again.')).mockResolvedValue(undefined);
    render(<ImageQuickUpload ariaLabel="Cover upload" pickerAriaLabel="Select cover" disabled={false} onUpload={onUpload} />);
    const file = new File(['image'], 'cover.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: 'Select cover' }), { dataTransfer: { files: [file] } });
    await user.click(screen.getByRole('button', { name: "Upload" }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Image upload failed"));
    await user.click(screen.getByRole('button', { name: "View Cover upload error" }));
    expect(screen.getByRole('dialog', { name: 'Cover upload error' })).toHaveTextContent('Image upload failed. Try again.');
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
