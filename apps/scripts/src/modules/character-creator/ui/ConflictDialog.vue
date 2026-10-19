<script setup lang="ts">
import { ccText } from '../i18n';
import { reactive } from 'vue';
import type { OpeningConflict } from '@daoyuan/catalog/opening/rules';
import CreatorDialog from './CreatorDialog.vue';
import { summarizeValue } from './fields';
const props = defineProps<{ conflicts: readonly OpeningConflict[] }>();
const emit = defineEmits<{ cancel: []; confirm: [resolutions: Record<string, 'keep' | 'replace'>] }>();
const resolutions = reactive<Record<string, 'keep' | 'replace'>>(Object.fromEntries(props.conflicts.map((item) => [item.id, 'keep'])));
</script>

<template>
  <CreatorDialog
    :title="ccText('Resolve duplicate names')"
    @close="emit('cancel')"
  >
    <p class="cc-muted">
      {{ ccText('These items have the same names as existing draft content. Choose whether to keep or replace each item. Cancel applies nothing.') }}
    </p>
    <fieldset
      v-for="(item, index) in conflicts"
      :key="item.id"
      class="cc-conflict"
    >
      <legend>{{ item.name }}</legend>
      <p>
        <span class="cc-muted">{{ ccText('Current:') }}</span>{{ summarizeValue(item.existing) }}
      </p>
      <p>
        <span class="cc-muted">{{ ccText('Selected:') }}</span>{{ summarizeValue(item.incoming) }}
      </p>
      <div class="cc-inline-options">
        <label>
          <input
            v-model="resolutions[item.id]"
            type="radio"
            :name="`conflict-${index}`"
            value="keep"
          >{{ ccText('Keep current') }}</label>
        <label>
          <input
            v-model="resolutions[item.id]"
            type="radio"
            :name="`conflict-${index}`"
            value="replace"
          >{{ ccText('Replace item') }}</label>
      </div>
    </fieldset>
    <footer class="cc-dialog__footer">
      <button
        type="button"
        class="cc-button cc-button--quiet"
        @click="emit('cancel')"
      >
        {{ ccText('Cancel') }}
      </button>
      <button
        type="button"
        class="cc-button cc-button--primary"
        @click="emit('confirm', resolutions)"
      >
        {{ ccText('Apply') }}
      </button>
    </footer>
  </CreatorDialog>
</template>
