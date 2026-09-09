import { describe, expect, it, vi } from 'vitest';
import { WorkshopRuntimeAdmissionError } from '../runtime/contracts';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

describe('Workshop bootstrap failure notice', () => {
  it('does not diagnose an unexpected initialization error as an old-script conflict', () => {
    const error = vi.fn();
    const source = { toastr: { error } } as unknown as Window;
    showWorkshopBootstrapFailure(source, new TypeError('private error payload'));
    const [message, title, options] = error.mock.calls[0]!;
    expect(title).toContain('初始化失败');
    expect(message).not.toContain('过期');
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('retains whole-page recovery advice for a known runtime admission failure', () => {
    const error = vi.fn();
    const source = { toastr: { error } } as unknown as Window;
    showWorkshopBootstrapFailure(source, new WorkshopRuntimeAdmissionError('different-release'));
    const [message] = error.mock.calls[0]!;
    expect(message).toContain('重新加载整个酒馆页面');
    expect(message).toContain('保存');
  });
});
