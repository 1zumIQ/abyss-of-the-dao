<script setup lang="ts">
import { ccText } from '../i18n';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import CcIcon from './CcIcon.vue';
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
let trigger: HTMLElement | null = null;
onMounted(() => {
  trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.value?.showModal();
});
onBeforeUnmount(() => { dialog.value?.close(); trigger?.focus(); });
</script>

<template>
  <dialog
    ref="dialog"
    class="cc-dialog"
    aria-labelledby="cc-dialog-title"
    @cancel.prevent="emit('close')"
  >
    <header class="cc-dialog__header">
      <h2 id="cc-dialog-title">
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
    <slot />
  </dialog>
</template>
