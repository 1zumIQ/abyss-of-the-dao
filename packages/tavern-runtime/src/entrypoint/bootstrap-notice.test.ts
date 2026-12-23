// @vitest-environment node

import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { brandWorkshopTavernFailure } from '../host-operations/errors';
import { WorkshopRuntimeAdmissionError } from '../runtime/contracts';
import { WorkshopBootstrapError } from './bootstrap-error';
import { showWorkshopBootstrapFailure } from './bootstrap-notice';

const reference = { failureId: '0123456789abcdef0123456789abcdef', releaseId: '20261019000000-a1b2c3d' };

function notice(failure: unknown) {
  const error = vi.fn();
  showWorkshopBootstrapFailure({ toastr: { error } } as unknown as Window, failure, reference);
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
    expect(title).toContain('startup error');
    expect(message).toContain('still fails');
    expect(message).toContain(reference.failureId);
    expect(message).not.toContain('private error payload');
    expect(options).toMatchObject({ timeOut: 0, closeButton: true, escapeHtml: true });
  });

  it('asks for a refresh or restart for a recognized legacy runtime', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('legacy'));
    expect(title).toContain('update available');
    expect(message).toContain('Refresh or restart Tavern');
    expect(message).toContain('disable older Workshop scripts');
  });

  it('explains update or mismatch first and asks to keep one script only if it returns', () => {
    const [message, title] = notice(new WorkshopRuntimeAdmissionError('different-release'));
    expect(title).toContain('update detected');
    expect(message).toContain('Refresh or restart Tavern');
    expect(message).toContain('keep only one Workshop script enabled');
  });

  it('does not infer a known diagnosis from an arbitrary error message', () => {
    const [, title] = notice(new Error('JS-Slash-Runner initializeGlobal is unavailable'));
    expect(title).toContain('startup error');
  });

  it('names the missing interface and its restore path for capability failures', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'host-api-missing',
      'JS-Slash-Runner capability is missing: getCurrentCharacterId',
      'getCurrentCharacterId',
    ));
    expect(title).toContain('Tavern features unavailable');
    expect(message).toContain('getCurrentCharacterId');
    expect(message).toContain('Tavern Helper');
    expect(message).toContain(reference.failureId);
  });

  it('names the missing browser features and points to a browser update', () => {
    const [message, title] = notice(new WorkshopBootstrapError(
      'browser-capabilities-missing',
      'Browser lacks features required by Workshop: structuredClone, MessageChannel',
      'structuredClone, MessageChannel',
    ));
    expect(title).toContain('Browser not supported');
    expect(message).toContain('structuredClone, MessageChannel');
    expect(message).toContain('Update it');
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
    expect(title).toContain('startup error');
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
