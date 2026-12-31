/** Bounded reason categories; the copied text and browser message never leave this module. */
export type ClipboardFailureReason = 'unavailable' | 'permission-denied' | 'not-focused' | 'unexpected';

export type ClipboardWriteResult =
  | Readonly<{ ok: true; method: 'clipboard-api' | 'legacy-command' }>
  | Readonly<{ ok: false; reason: ClipboardFailureReason }>;

export function classifyClipboardFailure(error: unknown, ownerDocument: Document = document): ClipboardFailureReason {
  // Errors can come from another realm's Clipboard object, so instanceof would miss them.
  const name = typeof error === 'object' && error && 'name' in error ? error.name : undefined;
  if (name === 'NotAllowedError') return ownerDocument.hasFocus() ? 'permission-denied' : 'not-focused';
  if (name === 'SecurityError') return 'permission-denied';
  return 'unexpected';
}

/** Local record only: expected browser denial is not error-level telemetry. */
export function recordClipboardFailure(
  operation: string,
  reason: ClipboardFailureReason,
  recovered = false,
): void {
  const details = { operation, reason, recovered };
  if (recovered) console.info('Clipboard API write failed', details);
  else console.warn('Clipboard write failed', details);
}

/**
 * Runs document.execCommand('copy') through a hidden text field. The field joins the focused
 * element's parent because a modal focus trap would pull focus back from one appended to body.
 */
function copyWithLegacyCommand(text: string): boolean {
  if (typeof document.execCommand !== 'function') return false;
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && active !== document.body ? active : null;
  const selection = document.getSelection();
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
    : [];
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.tabIndex = -1;
  field.setAttribute('aria-hidden', 'true');
  field.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none;font-size:1rem;user-select:text';
  (focused?.parentElement ?? document.body).appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    // A command that throws copied nothing, as one that answers false.
    return false;
  } finally {
    field.remove();
    focused?.focus({ preventScroll: true });
    if (selection && ranges.length) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }
}

/**
 * Writes text from a user gesture. Embedded browsers and iframes can deny the Clipboard API
 * outright while still allowing the legacy command, which needs the gesture's transient activation.
 * Callers keep the text available for manual copying when the result is not ok.
 */
export async function writeClipboardText(
  text: string,
  { operation }: Readonly<{ operation: string }>,
): Promise<ClipboardWriteResult> {
  let reason: ClipboardFailureReason = 'unavailable';
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (typeof clipboard?.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return { ok: true, method: 'clipboard-api' };
    } catch (error) {
      reason = classifyClipboardFailure(error);
    }
  }
  const recovered = copyWithLegacyCommand(text);
  recordClipboardFailure(operation, reason, recovered);
  return recovered ? { ok: true, method: 'legacy-command' } : { ok: false, reason };
}
