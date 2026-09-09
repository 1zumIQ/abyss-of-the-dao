import { describe, expect, it, vi } from 'vitest';
import { WorkshopRuntimeAdmissionError } from '../runtime/contracts';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

describe('Workshop bootstrap failure notice', () => {
  it('does not diagnose an unexpected initialization error as an old-script conflict', () => {
    const error = vi.fn();
    const source = { toastr: { error } } as unknown as Window;
    showWorkshopBootstrapFailure(source, new TypeError('private error payload'));
    const [message, title, options] = error.mock.calls[0]!;
    expect(title).toContain('暂时无法打开');
    expect(message).toContain('刷新酒馆页面重试');
    expect(message).not.toMatch(/兼容性|脚本|iframe|控制台/u);
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('asks to save and refresh for a recognized legacy version', () => {
    const error = vi.fn();
    const source = { toastr: { error } } as unknown as Window;
    showWorkshopBootstrapFailure(source, new WorkshopRuntimeAdmissionError('legacy'));
    const [message, title] = error.mock.calls[0]!;
    expect(title).toContain('刷新页面以更新');
    expect(message).toContain('刷新酒馆页面');
    expect(message).toContain('保存');
    expect(message).not.toMatch(/脚本|iframe|控制台/u);
  });

  it.each(['foreign', 'incompatible', 'different-release', 'disposing', 'disposed', 'incomplete'] as const)(
    'suggests a refresh without diagnosing an update for %s', (reason) => {
      const error = vi.fn();
      showWorkshopBootstrapFailure({ toastr: { error } } as unknown as Window,
        new WorkshopRuntimeAdmissionError(reason));
      const [message, title] = error.mock.calls[0]!;
      expect(title).toContain('暂时无法打开');
      expect(message).toContain('刷新酒馆页面重试');
      expect(message).toContain('保存');
      expect(message).not.toMatch(/兼容性|脚本|iframe|控制台/u);
      expect(message).not.toMatch(/无法解决|等待修复/u);
    },
  );
});
