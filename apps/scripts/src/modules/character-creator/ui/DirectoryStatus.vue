<script setup lang="ts">
import type { OpeningDirectoryClientState } from '../directory/client';
import CcIcon from './CcIcon.vue';
defineProps<{ state: OpeningDirectoryClientState }>();
const emit = defineEmits<{ retry: []; access: [] }>();
</script>

<template>
  <div
    v-if="state.status === 'loading' && !state.directory"
    class="cc-directory-status"
    aria-busy="true"
  >
    <p>正在读取预设目录…</p>
    <div class="cc-skeleton" />
    <div class="cc-skeleton cc-skeleton--short" />
  </div>
  <div
    v-else-if="state.status === 'access-required'"
    class="cc-directory-status"
  >
    <p>浏览预设需要先完成工坊访问验证，当前内容会保留。</p>
    <button
      type="button"
      class="cc-button"
      @click="emit('access')"
    >
      去验证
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
      <CcIcon name="refresh" />重试
    </button>
  </div>
</template>
