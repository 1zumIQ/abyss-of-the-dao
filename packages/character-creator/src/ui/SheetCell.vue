<script setup lang="ts">
import { ccText } from '../i18n';
import { useId } from 'vue';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';

/** One field of the character sheet: a small label row with its preset button, then the control. */
const props = defineProps<{ label: string; span: 1 | 2 | 3 | 4 | 6; inputId?: string; labelId?: string; required?: boolean; missing?: boolean; disabled?: boolean; preset?: boolean; count?: string; phoneFull?: boolean; expand?: boolean }>();
const emit = defineEmits<{ preset: []; expand: [] }>();
const generatedId = useId();
const id = props.inputId ?? generatedId;
</script>

<template>
  <div
    class="cc-cell"
    :class="[`cc-cell--span-${span}`, { 'cc-cell--missing': missing, 'cc-cell--phone-full': phoneFull }]"
  >
    <div class="cc-cell__label">
      <label
        v-if="!labelId"
        :for="id"
      >{{ label }}<span
        v-if="required"
        class="cc-cell__required"
        aria-hidden="true"
      >*</span></label>
      <span
        v-else
        :id="labelId"
      >{{ label }}</span>
      <span class="cc-cell__tools">
        <span
          v-if="count"
          class="cc-cell__count"
        >{{ count }}</span>
        <button
          v-if="expand"
          type="button"
          class="cc-preset-trigger cc-cell__preset"
          :aria-label="ccText('Expand {label}', { label })"
          :title="ccText('Expand {label}', { label })"
          :disabled="disabled"
          @click="emit('expand')"
        >
          <CcIcon name="expand" />
        </button>
        <PresetButton
          v-if="preset"
          class="cc-cell__preset"
          :label="ccText('Select {label} preset', { label })"
          icon-only
          :disabled="disabled"
          @click="emit('preset')"
        />
      </span>
    </div>
    <slot :id="id" />
  </div>
</template>
