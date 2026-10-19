<script setup lang="ts">
import { ccText } from '../i18n';
import CcIcon from './CcIcon.vue';
defineProps<{ label: string; disabled?: boolean; iconOnly?: boolean }>();
</script>

<template>
  <button
    type="button"
    class="cc-preset-trigger"
    :aria-label="label"
    :title="label"
    :disabled="disabled"
  >
    <CcIcon name="library" />
    <span v-if="!iconOnly">{{ ccText('Presets') }}</span>
  </button>
</template>
