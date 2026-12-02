import { computed, inject, type ComputedRef, type InjectionKey } from 'vue';

/** True while a preset page covers the editor; editor dialogs hide and come back when it closes. */
export const presetPageOpenKey: InjectionKey<ComputedRef<boolean>> = Symbol('cc-preset-page-open');
export function usePresetPageOpen(): ComputedRef<boolean> {
  return inject(presetPageOpenKey, computed(() => false));
}
