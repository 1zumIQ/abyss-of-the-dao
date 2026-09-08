<script setup lang="ts">
import { useId } from 'vue';
import PresetButton from './PresetButton.vue';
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
        >必填</span>
      </label>
      <PresetButton
        :label="`选择${label}预设`"
        icon-only
        :disabled="disabled"
        @click="emit('preset')"
      />
    </div>
    <slot :id="inputId ?? generatedId" />
  </div>
</template>
