import { WORKSHOP_RUNTIME_RELOAD_ADVICE, WorkshopRuntimeAdmissionError } from '../runtime/contracts';

export const WORKSHOP_BOOTSTRAP_RECOVERY_TITLE = '道渊工坊需要重新加载酒馆';
export const WORKSHOP_BOOTSTRAP_RECOVERY_MESSAGE = `创意工坊未能完成初始化。${WORKSHOP_RUNTIME_RELOAD_ADVICE}`;

/** JS-Slash-Runner exposes the host's Toastr in its script iframe. */
export function showWorkshopBootstrapFailure(source: Window, failure: unknown): void {
  try {
    const toastr: unknown = Reflect.get(source, 'toastr');
    if (typeof toastr !== 'object' || toastr === null) return;
    const error: unknown = Reflect.get(toastr, 'error');
    if (typeof error !== 'function') return;
    const requiresReload = failure instanceof WorkshopRuntimeAdmissionError;
    const message = requiresReload
      ? WORKSHOP_BOOTSTRAP_RECOVERY_MESSAGE
      : '创意工坊未能完成初始化。若重新加载后仍然失败，请反馈此问题，并附上控制台中的 Workshop 错误。';
    const title = requiresReload ? WORKSHOP_BOOTSTRAP_RECOVERY_TITLE : '道渊工坊初始化失败';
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
