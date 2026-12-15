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
