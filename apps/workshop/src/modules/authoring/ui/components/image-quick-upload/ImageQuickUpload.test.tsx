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
    const onUpload = vi.fn().mockRejectedValueOnce(new Error('图片上传失败，请重试。')).mockResolvedValue(undefined);
    render(<ImageQuickUpload ariaLabel="封面上传" pickerAriaLabel="选择封面" disabled={false} onUpload={onUpload} />);
    const file = new File(['image'], 'cover.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: '选择封面' }), { dataTransfer: { files: [file] } });
    await user.click(screen.getByRole('button', { name: '上传' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('图片上传失败'));
    await user.click(screen.getByRole('button', { name: '查看封面上传错误' }));
    expect(screen.getByRole('dialog', { name: '封面上传错误' })).toHaveTextContent('图片上传失败，请重试。');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: '上传' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '上传' })).toBeDisabled());
    expect(onUpload).toHaveBeenCalledTimes(2);
    expect(onUpload.mock.calls[1]?.[0]).toBe(file);
    expect(screen.queryByRole('button', { name: '查看封面上传错误' })).not.toBeInTheDocument();
  });
});
