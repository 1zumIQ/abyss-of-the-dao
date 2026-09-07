<script setup lang="ts">
import { ref, useId } from 'vue';
import CcIcon from './CcIcon.vue';
defineProps<{ title: string }>();
const emit = defineEmits<{ back: [] }>();
const titleId = useId();
const heading = ref<HTMLElement>();
defineExpose({ focus: () => heading.value?.focus({ preventScroll: true }) });
</script>

<template>
  <main
    class="cc-preset-page"
    :aria-labelledby="titleId"
  >
    <div class="cc-preset-page__bar">
      <button
        type="button"
        class="cc-page-back"
        @click="emit('back')"
      >
        <CcIcon name="back" />返回
      </button>
      <h1
        :id="titleId"
        ref="heading"
        tabindex="-1"
      >
        {{ title }}
      </h1>
      <slot name="hint" />
    </div>
    <slot />
  </main>
</template>
