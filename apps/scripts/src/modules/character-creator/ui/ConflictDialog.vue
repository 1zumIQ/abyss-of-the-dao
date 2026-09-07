<script setup lang="ts">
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
    title="处理同名内容"
    @close="emit('cancel')"
  >
    <p class="cc-muted">
      以下名称已在草稿中。逐项选择后，本次组合会一起应用；取消会保留原来的全部内容。
    </p>
    <fieldset
      v-for="(item, index) in conflicts"
      :key="item.id"
      class="cc-conflict"
    >
      <legend>{{ item.name }}</legend>
      <p>
        <span class="cc-muted">当前：</span>{{ summarizeValue(item.existing) }}
      </p>
      <p>
        <span class="cc-muted">选入：</span>{{ summarizeValue(item.incoming) }}
      </p>
      <div class="cc-inline-options">
        <label>
          <input
            v-model="resolutions[item.id]"
            type="radio"
            :name="`conflict-${index}`"
            value="keep"
          >保留当前</label>
        <label>
          <input
            v-model="resolutions[item.id]"
            type="radio"
            :name="`conflict-${index}`"
            value="replace"
          >整项替换</label>
      </div>
    </fieldset>
    <footer class="cc-dialog__footer">
      <button
        type="button"
        class="cc-button cc-button--quiet"
        @click="emit('cancel')"
      >
        取消本次选用
      </button>
      <button
        type="button"
        class="cc-button cc-button--primary"
        @click="emit('confirm', resolutions)"
      >
        应用选择
      </button>
    </footer>
  </CreatorDialog>
</template>
