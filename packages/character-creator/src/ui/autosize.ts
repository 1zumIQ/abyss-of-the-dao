import type { Directive } from 'vue';

/** Grows a textarea with its text. CSS `field-sizing: content` does this where supported; elsewhere the
    height follows `scrollHeight`, and the element's CSS min and max block sizes still bound it. */
type Sized = HTMLTextAreaElement & { ccFit?: () => void };
const native = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

export const vAutosize: Directive<Sized> = {
  mounted(element) {
    if (native) return;
    element.ccFit = () => {
      element.style.height = 'auto';
      if (element.scrollHeight) element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
    };
    element.addEventListener('input', element.ccFit);
    element.ccFit();
  },
  updated(element) { element.ccFit?.(); },
  beforeUnmount(element) { if (element.ccFit) element.removeEventListener('input', element.ccFit); },
};
