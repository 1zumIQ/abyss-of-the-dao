<script setup lang="ts">
import { ccText } from '../i18n';
import type { OpeningDirectoryClientState } from '../directory/client';
import CcIcon from './CcIcon.vue';
import FailureDetails from './FailureDetails.vue';
defineProps<{ state: OpeningDirectoryClientState }>();
const emit = defineEmits<{ retry: []; access: [] }>();
</script>

<template>
  <div
    v-if="state.status === 'loading' && !state.directory"
    class="cc-directory-status"
    aria-busy="true"
  >
    <p>{{ ccText('Loading preset directory…') }}</p>
    <div class="cc-skeleton" />
    <div class="cc-skeleton cc-skeleton--short" />
  </div>
  <div
    v-else-if="state.status === 'access-required'"
    class="cc-directory-status"
  >
    <p>{{ ccText('Verify Workshop access to browse presets. Your current content is preserved.') }}</p>
    <button
      type="button"
      class="cc-button"
      @click="emit('access')"
    >
      {{ ccText('Verify access') }}
    </button>
  </div>
  <div
    v-else-if="state.status === 'error'"
    class="cc-directory-status"
    role="status"
  >
    <p>{{ ccText(state.error?.key ?? 'The preset directory is temporarily unavailable.') }}</p>
    <FailureDetails
      v-if="state.error?.failure"
      :failure="state.error.failure"
    />
    <button
      type="button"
      class="cc-button"
      @click="emit('retry')"
    >
      <CcIcon name="refresh" />{{ ccText('Retry') }}
    </button>
  </div>
</template>
