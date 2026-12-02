<script setup lang="ts">
import type { CcIconName } from './icons';
import CcIcon from './CcIcon.vue';

/** The one empty state: a mark, an optional title, a sentence, and the action when there is something to do. */
defineProps<{ icon: CcIconName; title?: string; text: string }>();
</script>

<template>
  <div class="cc-empty">
    <span
      class="cc-empty__mark"
      aria-hidden="true"
    ><CcIcon :name="icon" /></span>
    <h2
      v-if="title"
      class="cc-empty__title"
    >
      {{ title }}
    </h2>
    <p class="cc-empty__text">
      {{ text }}
    </p>
    <slot />
  </div>
</template>
