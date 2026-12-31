// @vitest-environment node

import { tavernText } from '../messages';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { brandWorkshopTavernFailure } from '../host-operations/errors';
import { WorkshopRuntimeAdmissionError } from '../runtime/contracts';
import { WorkshopBootstrapError } from './bootstrap-error';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

const reference = { failureId: '0123456789abcdef0123456789abcdef', releaseId: '20261019000000-a1b2c3d' };

function notice(failure: unknown) {
  const error = vi.fn();
  showWorkshopBootstrapFailure({ toastr: { error, warning: error } } as unknown as Window, failure, reference);
  return error.mock.calls[0]!;
}

/**
 * A script frame whose host Toastr renders on the Tavern page: clicks land
 * there, so the page's clipboard receives the copy.
 */
function frameOnTavernPage(writeText: (text: string) => Promise<void>) {
  const toasts = { error: vi.fn(), success: vi.fn(), warning: vi.fn() };
  const page = {
    document: { querySelector: () => ({}) },
    navigator: { clipboard: { writeText } },
  } as unknown as Window;
  Object.assign(page, { parent: page });
  Reflect.set(page.document, 'defaultView', page);
  const frame = { toastr: toasts, parent: page } as unknown as Window;
  return { frame, toasts };
}

describe('Workshop bootstrap failure notice', () => {
  it('offers an escalation for unknown errors without exposing arbitrary payloads', () => {
    const [message, title, options] = notice(new TypeError('<private error payload>'));
    expect(title).toBe(tavernText('Workshop startup error'));
    expect(options.onclick).toEqual(expect.any(Function));
    expect(message).toContain(reference.failureId);
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('asks for a refresh or restart for a recognized legacy runtime', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('legacy'));
    expect(title).toBe(tavernText('Workshop needs a page refresh'));
    expect(message).toContain(tavernText("This page is running an older Workshop version. Save your edits and refresh the Tavern page. If this notice returns, check for enabled older scripts."));
    expect(message).not.toContain(reference.failureId);
  });

  it('explains update or mismatch first and asks to keep one script only if it returns', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('different-release'));
    expect(title).toBe(tavernText('Workshop version conflict'));
    expect(message).not.toContain(reference.failureId);
    expect(message).toContain(tavernText("The startup script and loaded Workshop have different versions. Check global and character scripts, keep the intended version and channel, save your work, and refresh the Tavern page."));
  });

  it('waits for an in-flight mutation instead of prompting a refresh', () => {
    const [message, , options] = notice(new WorkshopRuntimeAdmissionError('disposing'));
    expect(message).toContain(tavernText("Workshop has not finished cleaning up. Save your edits, refresh the Tavern page, and reopen Workshop."));
    expect(options).not.toHaveProperty('onclick');
  });

  it('does not infer a known diagnosis from an arbitrary error message', () => {
    const [, title] = notice(new Error('JS-Slash-Runner initializeGlobal is unavailable'));
    expect(title).toBe(tavernText('Workshop startup error'));
  });

  it('keeps the interface name out of the recovery instructions', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'host-api-missing',
      'JS-Slash-Runner capability is missing: getCurrentCharacterId',
      'getCurrentCharacterId',
    ));
    expect(title).toBe(tavernText('Incomplete Tavern API'));
    expect(message).not.toContain('getCurrentCharacterId');
    expect(message).toContain(tavernText("Tavern is missing the “{capability}” API required by Workshop. Update Tavern Helper to a supported version. If this continues, check Tavern compatibility. Save your work and refresh the Tavern page to retry."));
    expect(message).not.toContain(reference.failureId);
  });

  it('keeps browser API names in the copied report', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'browser-capabilities-missing',
      'Browser lacks features required by Workshop: structuredClone, MessageChannel',
      'structuredClone, MessageChannel',
    ));
    expect(title).toBe(tavernText('Browser not supported'));
    expect(message).not.toContain('structuredClone');
    expect(message).toContain(tavernText("This browser or WebView lacks features required by Workshop: {capability}. Update it or open Tavern in another browser."));
  });

  it('renders a capability failure without the template placeholder when the name is absent', () => {
    const [message] = notice(new WorkshopBootstrapError('host-api-missing', 'capability is missing'));
    expect(message).not.toContain('{capability}');
  });

  it('recognizes a foreign realm copy of the classified errors through the reason brand', () => {
    const foreignRealmError: unknown = runInNewContext(`Object.defineProperty(
      new Error('Workshop runtime has been disposed'),
      Symbol.for('@daoyuan/workshop/tavern/failure-reason'),
      { value: 'disposed' },
    )`);
    expect(foreignRealmError).not.toBeInstanceOf(Error);
    expect(notice(foreignRealmError).slice(0, 2)).toEqual(notice(new WorkshopRuntimeAdmissionError('disposed')).slice(0, 2));
  });

  it('escalates a reason this release does not recognize instead of guessing', () => {
    const futureReleaseError = new Error('Workshop runtime requires a newer loader');
    brandWorkshopTavernFailure(futureReleaseError, 'future-reason');
    const [message, title] = notice(futureReleaseError);
    expect(title).toBe(tavernText('Workshop startup error'));
    expect(message).not.toContain('future-reason');
  });

  it('does not replace the original failure when host presentation is unavailable', () => {
    expect(() => showWorkshopBootstrapFailure({} as Window, new Error('original'), reference)).not.toThrow();
    expect(() => showWorkshopBootstrapFailure({ toastr: { error() { throw new Error('host'); } } } as unknown as Window,
      new Error('original'), reference)).not.toThrow();
  });

  it('copies the failure ID, stage and reason on the Tavern page when the notice is clicked', async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    const { frame, toasts } = frameOnTavernPage(writeText);
    showWorkshopBootstrapFailure(frame, new WorkshopBootstrapError('controller-timeout', 'Controller did not register'), reference);
    const [, , options] = toasts.error.mock.calls[0]! as [string, string, { onclick: () => void }];

    options.onclick();

    await vi.waitFor(() => expect(toasts.success).toHaveBeenCalledOnce());
    const copied = String(writeText.mock.calls[0]?.[0]).split('\n');
    expect(copied).toEqual(expect.arrayContaining([
      `Diagnostic ID: ${reference.failureId}`,
      'App: scripts',
      'Runtime: tavern',
      `Release: ${reference.releaseId}`,
      'Operation: bootstrap',
      'Reason: controller-timeout',
      'WorkshopBootstrapError: Controller did not register',
    ]));
  });

  it('leaves a persistent warning with the ID when the page denies the clipboard', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const { frame, toasts } = frameOnTavernPage(async () => { throw denied; });
    showWorkshopBootstrapFailure(frame, new Error('unexpected'), reference);
    const [, , options] = toasts.error.mock.calls[0]! as [string, string, { onclick: () => void }];

    // Toastr hides the clicked notice, so the warning must hold the ID itself.
    options.onclick();

    await vi.waitFor(() => expect(toasts.warning).toHaveBeenCalledOnce());
    const [message, , warningOptions] = toasts.warning.mock.calls[0]! as [string, string, Record<string, unknown>];
    expect(message).toContain(reference.failureId);
    expect(warningOptions).toMatchObject({ timeOut: 0, extendedTimeOut: 0, closeButton: true, tapToDismiss: false });
    expect(warningOptions).not.toHaveProperty('onclick');
    expect(toasts.success).not.toHaveBeenCalled();
  });
});
