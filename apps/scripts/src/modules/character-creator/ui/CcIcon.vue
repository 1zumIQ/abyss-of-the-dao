<script setup lang="ts">
import { iconPaths, type CcIconName } from './icons';
defineProps<{ name: CcIconName }>();
</script>

<template>
  <svg
    class="cc-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path
      v-for="d in iconPaths[name]"
      :key="d"
      :d="d"
    />
  </svg>
</template>
