import { WORKSHOP_RUNTIME_RELOAD_ADVICE } from '../runtime/contracts';

export const WORKSHOP_BOOTSTRAP_RECOVERY_TITLE = '道渊工坊需要重新加载酒馆';
export const WORKSHOP_BOOTSTRAP_RECOVERY_MESSAGE = `创意工坊未能完成初始化。${WORKSHOP_RUNTIME_RELOAD_ADVICE}`;

/** JS-Slash-Runner exposes the host's Toastr in its script iframe. */
export function showWorkshopBootstrapFailure(source: Window): void {
  try {
    const toastr: unknown = Reflect.get(source, 'toastr');
    if (typeof toastr !== 'object' || toastr === null) return;
    const error: unknown = Reflect.get(toastr, 'error');
    if (typeof error !== 'function') return;
    error.call(toastr, WORKSHOP_BOOTSTRAP_RECOVERY_MESSAGE, WORKSHOP_BOOTSTRAP_RECOVERY_TITLE, {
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
