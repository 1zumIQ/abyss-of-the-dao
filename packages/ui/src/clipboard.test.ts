// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeClipboardText } from '@daoyuan/ui/clipboard';

const secret = 'private diagnostic text';

function stubClipboard(writeText?: () => Promise<void>) {
  vi.stubGlobal('navigator', writeText ? { clipboard: { writeText } } : {});
}

function stubLegacyCommand(implementation: (command: string) => boolean) {
  const execCommand = vi.fn(implementation);
  Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
  return execCommand;
}

describe('writeClipboardText', () => {
  let info: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'execCommand');
    document.body.replaceChildren();
  });

  it('uses the Clipboard API without touching the page or leaving a record', async () => {
    const writeText = vi.fn(async () => undefined);
    stubClipboard(writeText);
    const execCommand = stubLegacyCommand(() => true);

    await expect(writeClipboardText(secret, { operation: 'test' })).resolves.toEqual({ ok: true, method: 'clipboard-api' });

    expect(writeText).toHaveBeenCalledWith(secret);
    expect(execCommand).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('recovers from a permission denial with the selected text and records the denial', async () => {
    stubClipboard(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const copied: string[] = [];
    stubLegacyCommand((command) => {
      const field = document.activeElement as HTMLTextAreaElement;
      copied.push(`${command}:${field.value.slice(field.selectionStart, field.selectionEnd)}`);
      return true;
    });

    await expect(writeClipboardText(secret, { operation: 'test' })).resolves.toEqual({ ok: true, method: 'legacy-command' });

    expect(copied).toEqual([`copy:${secret}`]);
    expect(info).toHaveBeenCalledWith(expect.any(String), { operation: 'test', reason: 'permission-denied', recovered: true });
    expect(warn).not.toHaveBeenCalled();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('reports a missing Clipboard API and total fallback failure without logging the text', async () => {
    stubClipboard();
    stubLegacyCommand(() => false);

    await expect(writeClipboardText(secret, { operation: 'test' })).resolves.toEqual({ ok: false, reason: 'unavailable' });

    expect(warn).toHaveBeenCalledWith(expect.any(String), { operation: 'test', reason: 'unavailable', recovered: false });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ['not-focused', new DOMException('Document is not focused', 'NotAllowedError'), false],
    ['permission-denied', new DOMException('Blocked', 'SecurityError'), true],
    ['unexpected', new Error(secret), true],
  ])('classifies a rejection as %s when the legacy command is missing', async (reason, rejection, focused) => {
    stubClipboard(() => Promise.reject(rejection));
    vi.spyOn(document, 'hasFocus').mockReturnValue(focused);

    await expect(writeClipboardText(secret, { operation: 'test' })).resolves.toEqual({ ok: false, reason });

    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
  });

  it('treats a throwing legacy command as a failed fallback', async () => {
    stubClipboard();
    stubLegacyCommand(() => { throw new Error('blocked'); });

    await expect(writeClipboardText(secret, { operation: 'test' })).resolves.toEqual({ ok: false, reason: 'unavailable' });
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('stays inside a focus-trapping dialog and restores focus to the control', async () => {
    stubClipboard();
    const dialog = document.createElement('div');
    const trigger = document.createElement('button');
    dialog.append(trigger);
    document.body.append(dialog);
    trigger.focus();
    let focusedInsideDialog = false;
    stubLegacyCommand(() => {
      focusedInsideDialog = dialog.contains(document.activeElement) && document.activeElement !== trigger;
      return true;
    });

    await writeClipboardText(secret, { operation: 'test' });

    expect(focusedInsideDialog).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });
});
