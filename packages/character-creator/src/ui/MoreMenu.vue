<script setup lang="ts">
import { ccText, changeCreatorLocale, creatorLocale } from '../i18n';
import { onBeforeUnmount, ref, useId, watch } from 'vue';
import CcIcon from './CcIcon.vue';

/** The top bar's overflow menu; it holds the interface language. */
const open = ref(false);
const id = useId();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
function onOutsideClick(event: MouseEvent) {
  if (root.value && !root.value.contains(event.target as Node)) open.value = false;
}
watch(open, (value) => {
  if (value) document.addEventListener('click', onOutsideClick, true);
  else document.removeEventListener('click', onOutsideClick, true);
});
onBeforeUnmount(() => document.removeEventListener('click', onOutsideClick, true));
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return;
  event.stopPropagation();
  open.value = false;
  trigger.value?.focus();
}
</script>

<template>
  <span
    ref="root"
    class="cc-menu"
    @keydown="onKeydown"
  >
    <button
      ref="trigger"
      type="button"
      class="cc-icon-button"
      :aria-label="ccText('More options')"
      :title="ccText('More options')"
      :aria-expanded="open"
      :aria-controls="id"
      @click="open = !open"
    >
      <CcIcon name="more" />
    </button>
    <span
      v-if="open"
      :id="id"
      class="cc-menu__panel"
    >
      <label class="cc-menu__row">
        <span>{{ ccText('Language') }}</span>
        <select
          class="cc-menu__select"
          :value="creatorLocale"
          @change="changeCreatorLocale(($event.target as HTMLSelectElement).value === 'zh' ? 'zh' : 'en')"
        >
          <option value="en">English</option>
          <option value="zh">{{ ccText('Chinese (Simplified)') }}</option>
        </select>
      </label>
    </span>
  </span>
</template>
