import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';

type TextEdit = { currentTarget: HTMLInputElement | HTMLTextAreaElement };

/**
 * Apply the schema's code-point budget before the form reads an edit. The
 * browser places the caret after the insertion in UTF-16 units. Keep the
 * untouched suffix, removing only overflow immediately before the caret.
 */
function fitInsertion({ currentTarget: field }: TextEdit, maximum: number): boolean {
  const { value, selectionEnd } = field;
  if (value.length <= maximum || selectionEnd === null || codePointLength(value) <= maximum) return false;
  const remaining = maximum - codePointLength(value.slice(selectionEnd));
  const prefix = truncateCodePoints(value.slice(0, selectionEnd), remaining);
  field.setRangeText('', prefix.length, selectionEnd, 'end');
  return true;
}

/** Capture runs before React onChange and Vue v-model, including paste and drop. */
export function codePointLimit(maximum: number | undefined) {
  if (maximum === undefined) return {};
  return {
    // Use native beforeinput for both frameworks. React's synthetic event
    // does not carry all edit types (notably paste and line breaks).
    onFocusCapture({ currentTarget: field }: TextEdit) {
      const beforeInput = (event: Event) => {
        if (!(event instanceof InputEvent) || event.defaultPrevented) return;
        const { value, selectionStart, selectionEnd } = field;
        if (selectionStart === null || selectionEnd === null) return;
        const text = event.inputType === 'insertLineBreak' ? '\n' : event.data;
        if (event.isComposing) field.removeAttribute('maxlength');
        if (!text || value.length + text.length <= maximum) return;
        const available = maximum - codePointLength(value.slice(0, selectionStart)) - codePointLength(value.slice(selectionEnd));
        const fitted = truncateCodePoints(text, available);
        if (fitted === text) return;
        if (event.isComposing) {
          // IME edits are not cancelable. Give the browser the exact UTF-16
          // capacity for this candidate so it clips inside its Undo transaction.
          field.maxLength = value.length - (selectionEnd - selectionStart) + fitted.length;
          return;
        }
        if (!event.cancelable) return;
        // Reject overflow before the browser records it. A partial paste
        // must remain a single undoable edit.
        if (!fitted || field.ownerDocument.execCommand?.('insertText', false, fitted)) event.preventDefault();
      };
      field.addEventListener('beforeinput', beforeInput);
      field.addEventListener('blur', () => field.removeEventListener('beforeinput', beforeInput), { once: true });
    },
    onInputCapture(event: TextEdit & { nativeEvent?: Event }) {
      const input = event.nativeEvent ?? event;
      if (!('isComposing' in input && input.isComposing)) fitInsertion(event, maximum);
    },
    // React also accepts native change events without a preceding input.
    onChangeCapture(event: TextEdit & { nativeEvent: Event }) {
      if (event.nativeEvent.type === 'change') fitInsertion(event, maximum);
    },
    onCompositionEndCapture(event: TextEdit) {
      event.currentTarget.removeAttribute('maxlength');
      // Some hosts deliver the last input before compositionend.
      if (fitInsertion(event, maximum)) {
        event.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },
  };
}
