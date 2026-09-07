<script setup lang="ts">
import { useId } from 'vue';
defineProps<{ label: string; inputId?: string; required?: boolean; disabled?: boolean }>();
const emit = defineEmits<{ preset: [] }>();
const generatedId = useId();
</script>

<template>
  <div class="cc-field">
    <div class="cc-field__heading">
      <label :for="inputId ?? generatedId">
        {{ label }}<span
          v-if="required"
          class="cc-required"
          aria-hidden="true"
        >*</span>
      </label>
      <button
        type="button"
        class="cc-text-button cc-preset-trigger"
        :aria-label="`从工坊选择${label}`"
        :disabled="disabled"
        @click="emit('preset')"
      >
        选预设 <span aria-hidden="true">↗</span>
      </button>
    </div>
    <slot :id="inputId ?? generatedId" />
  </div>
</template>
