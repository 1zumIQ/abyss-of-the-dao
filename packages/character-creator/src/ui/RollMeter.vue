<script setup lang="ts">
import { ccText } from '../i18n';
import { computed } from 'vue';

/** Rolls used out of the mode's limit, as a row of pips and a count. */
const props = defineProps<{ used: number; limit: number }>();
const pips = computed(() => Array.from({ length: props.limit }, (_, index) => index < props.used));
</script>

<template>
  <span
    class="cc-meter"
    role="img"
    :aria-label="ccText('Rolled {used} of {limit}', { used, limit })"
  >
    <span class="cc-meter__pips"><span
      v-for="(on, index) in pips"
      :key="index"
      class="cc-meter__pip"
      :class="{ 'cc-meter__pip--used': on }"
    /></span>
    <span
      class="cc-meter__text"
      aria-hidden="true"
    >{{ used }} / {{ limit }}</span>
  </span>
</template>
