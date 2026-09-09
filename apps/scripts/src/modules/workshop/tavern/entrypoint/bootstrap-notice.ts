import { WorkshopRuntimeAdmissionError } from '../runtime/contracts';

/** JS-Slash-Runner exposes the host's Toastr in its script iframe. */
export function showWorkshopBootstrapFailure(source: Window, failure: unknown): void {
  try {
    const toastr: unknown = Reflect.get(source, 'toastr');
    if (typeof toastr !== 'object' || toastr === null) return;
    const error: unknown = Reflect.get(toastr, 'error');
    if (typeof error !== 'function') return;
    const reason = failure instanceof WorkshopRuntimeAdmissionError ? failure.reason : undefined;
    const requiresReload = reason === 'legacy';
    const message = requiresReload
      ? '请先保存正在编辑的内容，再刷新酒馆页面。'
      : '请先保存正在编辑的内容，再刷新酒馆页面重试。';
    const title = requiresReload ? '请刷新页面以更新创意工坊' : '创意工坊暂时无法打开';
    error.call(toastr, message, title, {
      timeOut: 0,
      extendedTimeOut: 0,
      closeButton: true,
      escapeHtml: true,
      preventDuplicates: true,
    });
  } catch {
    // Host presentation is best effort; the entrypoint reports the original error.
  }
}
