import { WorkshopTavernHostError } from './errors';
import { readSillyTavernContext } from './host-window';
import { isHostRecord } from './values';

export function hostCapabilityUnavailable(name: string): WorkshopTavernHostError {
  return new WorkshopTavernHostError('host-capability-unavailable', `Tavern ${name} is unavailable`);
}

/** The named function on a host record, read now, or `host-capability-unavailable`. */
export function requireHostFunction(owner: Record<string, unknown>, name: string): (...args: unknown[]) => unknown {
  const value = owner[name];
  if (typeof value !== 'function') throw hostCapabilityUnavailable(name);
  return value as (...args: unknown[]) => unknown;
}

/** Calls a member of the window's current SillyTavern context with that context as `this`. */
export function callContextFunction(sourceWindow: Window, name: string, ...args: unknown[]): unknown {
  const context = readSillyTavernContext(sourceWindow);
  return requireHostFunction(context, name).call(context, ...args);
}

/** Calls a global function of the window, such as a projected Tavern Helper function, with the window as `this`. */
export function callWindowFunction(sourceWindow: Window, name: string, ...args: unknown[]): unknown {
  return requireHostFunction(sourceWindow as unknown as Record<string, unknown>, name).call(sourceWindow, ...args);
}

/** Refreshes an open Worldbook editor; never throws or rejects. */
export function requestWorldbookEditorReload(sourceWindow: Window, name: string): void {
  try {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The save already persisted; an open editor that cannot reload only shows the previous copy until the user reopens it.
    void Promise.resolve(callContextFunction(sourceWindow, 'reloadWorldInfoEditor', name)).catch(() => undefined);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Same refresh, failing synchronously or absent on hosts without reloadWorldInfoEditor.
  } catch {
    // An editor refresh never fails a persisted save.
  }
}

/** Shows a toast through the window's `toastr` at `level`. */
export function showTavernToast(
  sourceWindow: Window,
  level: 'error' | 'warning' | 'success',
  message: string,
  title: string,
  options: Readonly<Record<string, unknown>>,
): void {
  const toastr: unknown = Reflect.get(sourceWindow, 'toastr');
  if (!isHostRecord(toastr)) throw hostCapabilityUnavailable('toastr');
  requireHostFunction(toastr, level).call(toastr, message, title, options);
}
