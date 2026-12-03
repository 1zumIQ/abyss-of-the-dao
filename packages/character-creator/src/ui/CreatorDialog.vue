<script setup lang="ts">
import { ccText } from '../i18n';
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import CcIcon from './CcIcon.vue';
/** A modal with a fixed header, a scrolling body and an optional fixed footer. `suspended` hides it without
    closing it, so an editor can hand the frame to a preset page and come back with its state intact. */
const props = defineProps<{ title: string; suspended?: boolean; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const titleId = useId();
let trigger: HTMLElement | null = null;
onMounted(() => {
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!props.suspended) dialog.value?.showModal();
});
watch(() => props.suspended, (suspended) => {
  if (suspended) dialog.value?.close();
  else if (!dialog.value?.open) dialog.value?.showModal();
});
onBeforeUnmount(() => { dialog.value?.close(); trigger?.focus(); });
</script>

<template>
  <dialog
    ref="dialog"
    class="cc-dialog"
    :class="{ 'cc-dialog--wide': wide }"
    :aria-labelledby="titleId"
    @cancel.prevent="emit('close')"
  >
    <header class="cc-dialog__header">
      <h2 :id="titleId">
        {{ title }}
      </h2>
      <button
        type="button"
        class="cc-icon-button"
        :aria-label="ccText('Close')"
        @click="emit('close')"
      >
        <CcIcon name="close" />
      </button>
    </header>
    <div class="cc-dialog__body">
      <slot />
    </div>
    <footer
      v-if="$slots.footer"
      class="cc-dialog__footer"
    >
      <slot name="footer" />
    </footer>
  </dialog>
</template>
