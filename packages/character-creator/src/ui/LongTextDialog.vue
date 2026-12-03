<script setup lang="ts">
import { ccText } from '../i18n';
import { onMounted, ref } from 'vue';
import CreatorDialog from './CreatorDialog.vue';

/** A roomy editor for one long sheet field. Typing edits the draft directly, so Done only closes it. */
defineProps<{ title: string; value: string; max: number; disabled?: boolean }>();
const emit = defineEmits<{ input: [value: string]; close: [] }>();
const text = ref<HTMLTextAreaElement>();
onMounted(() => {
  const element = text.value;
  if (!element) return;
  element.focus();
  element.setSelectionRange(element.value.length, element.value.length);
});
</script>

<template>
  <CreatorDialog
    :title="title"
    wide
    @close="emit('close')"
  >
    <textarea
      ref="text"
      class="cc-textarea cc-textarea--fill"
      :aria-label="title"
      :value="value"
      :maxlength="max"
      :disabled="disabled"
      @input="emit('input', ($event.target as HTMLTextAreaElement).value)"
    />
    <template #footer>
      <span class="cc-dialog__meta">{{ value.length }} / {{ max }}</span>
      <button
        type="button"
        class="cc-button cc-button--primary"
        @click="emit('close')"
      >
        {{ ccText('Done') }}
      </button>
    </template>
  </CreatorDialog>
</template>
