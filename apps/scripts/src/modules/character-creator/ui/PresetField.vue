<script setup lang="ts">
import { ccText } from '../i18n';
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
        >{{ ccText('Required') }}</span>
      </label>
      <PresetButton
        :label="`${ccText('Select')}${label}${ccText(' presets')}`"
        icon-only
        :disabled="disabled"
        @click="emit('preset')"
      />
    </div>
    <slot :id="inputId ?? generatedId" />
  </div>
</template>
