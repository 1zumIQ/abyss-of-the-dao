<script setup lang="ts">
import { ccText } from '../i18n';
import CcIcon from './CcIcon.vue';

/** "Showing 30 of 486" and a button for the next page, under a paged list. */
defineProps<{ shown: number; total: number; step: number }>();
const emit = defineEmits<{ more: [] }>();
</script>

<template>
  <div class="cc-more">
    <span>{{ ccText('Showing {shown} of {total}', { shown, total }) }}</span>
    <button
      v-if="shown < total"
      type="button"
      class="cc-button cc-button--outline cc-button--sm"
      @click="emit('more')"
    >
      {{ ccText('Show {count} more', { count: Math.min(step, total - shown) }) }}<CcIcon
        class="cc-chevron"
        name="chevron"
      />
    </button>
  </div>
</template>
