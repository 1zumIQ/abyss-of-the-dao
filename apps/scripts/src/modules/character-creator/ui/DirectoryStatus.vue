<script setup lang="ts">
import type { OpeningDirectoryClientState } from '../directory/client';
defineProps<{ state: OpeningDirectoryClientState }>();
const emit = defineEmits<{ retry: []; access: [] }>();
</script>

<template>
  <div
    v-if="state.status === 'loading' && !state.directory"
    class="cc-directory-status"
    aria-busy="true"
  >
    <p>正在读取预设目录，仍可自由填写。</p>
    <div class="cc-skeleton" />
    <div class="cc-skeleton cc-skeleton--short" />
  </div>
  <div
    v-else-if="state.status === 'access-required'"
    class="cc-directory-status"
  >
    <p>读取预设需要完成 Workshop 访问验证。草稿会保留在当前步骤。</p>
    <button
      type="button"
      class="cc-button"
      @click="emit('access')"
    >
      展开访问验证
    </button>
  </div>
  <div
    v-else-if="state.status === 'error'"
    class="cc-directory-status"
    role="status"
  >
    <p>{{ state.error?.message ?? '预设目录暂时无法读取。' }}</p>
    <button
      type="button"
      class="cc-button"
      @click="emit('retry')"
    >
      重试读取
    </button>
  </div>
</template>
