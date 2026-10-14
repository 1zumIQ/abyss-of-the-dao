<script setup lang="ts">
import { ccText } from '../i18n';
import { onBeforeUnmount, ref, useId, watch } from 'vue';
import CcIcon from './CcIcon.vue';
defineProps<{ label: string; align?: 'start' | 'end' }>();
const open = ref(false);
const panelId = useId();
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
    class="cc-help"
    @keydown="onKeydown"
  >
    <button
      ref="trigger"
      type="button"
      class="cc-help__trigger"
      :aria-expanded="open"
      :aria-controls="panelId"
      :aria-label="`${ccText('View ')}${label}${ccText(' details')}`"
      @click="open = !open"
    >
      <CcIcon name="help" />
    </button>
    <span
      v-if="open"
      :id="panelId"
      role="note"
      :class="align === 'end' ? 'cc-help__panel cc-help__panel--end' : 'cc-help__panel'"
    ><slot /></span>
  </span>
</template>
