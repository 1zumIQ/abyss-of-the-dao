import { codePointLimit } from '@daoyuan/ui/code-point-limit';

/** Vue hyphenates camel-cased event names. Keep the native compositionend spelling. */
export function textLimit(maximum: number) {
  const { onPaste, onInputCapture, onCompositionEndCapture } = codePointLimit(maximum);
  return { onPaste, onInputCapture, onCompositionendCapture: onCompositionEndCapture };
}
