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
    onPaste(event: Pick<ClipboardEvent, 'currentTarget' | 'clipboardData' | 'defaultPrevented' | 'preventDefault'>) {
      if (event.defaultPrevented || !event.clipboardData) return;
      const field = event.currentTarget;
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
      const { value, selectionStart, selectionEnd } = field;
      if (field.readOnly || field.disabled || selectionStart === null || selectionEnd === null) return;
      const text = event.clipboardData.getData('text/plain').replace(/\r\n?|\n/g, field instanceof HTMLTextAreaElement ? '\n' : '');
      const available = maximum - codePointLength(value.slice(0, selectionStart)) - codePointLength(value.slice(selectionEnd));
      const fitted = truncateCodePoints(text, available);
      if (fitted === text) return;
      // Post-paste setRangeText breaks native Undo. Insert the fitting prefix as
      // one browser edit so undo/redo also reach the form through input events.
      if (!fitted || field.ownerDocument.execCommand?.('insertText', false, fitted)) event.preventDefault();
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
      // Some hosts deliver the last input before compositionend.
      if (fitInsertion(event, maximum)) {
        event.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },
  };
}
