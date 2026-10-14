/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ImageQuickUpload } from './ImageQuickUpload';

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
});
