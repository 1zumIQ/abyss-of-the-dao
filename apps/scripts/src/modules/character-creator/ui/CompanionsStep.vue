<script setup lang="ts">
import { ref } from 'vue';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import HelpHint from './HelpHint.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import { summarizeValue } from './fields';
defineProps<{ draft: OpeningDraft; selected?: number; disabled: boolean }>();
const emit = defineEmits<{ select: [index: number]; add: [item: Companion]; update: [item: Companion]; remove: [index: number]; field: [field: AtomicField, apply?: (value: unknown) => void] }>();
const adding = ref(false);
const editing = ref(false);
function save(item: Companion | Technique | Fortune) { if (adding.value) emit('add', item); else emit('update', item); adding.value = false; editing.value = false; }
</script>

<template>
  <div class="cc-section-heading">
    <h2>
      道侣 <span
        v-if="draft.mode === 'simple'"
        class="cc-count"
      >{{ draft.companions.length }}</span>
    </h2>
    <div class="cc-item-actions">
      <button
        type="button"
        class="cc-text-button"
        :disabled="disabled"
        @click="emit('field', 'companions')"
      >
        <CcIcon name="library" />道侣预设
      </button>
      <button
        v-if="draft.mode === 'simple'"
        type="button"
        class="cc-text-button"
        :disabled="disabled"
        @click="adding = true; editing = false"
      >
        <CcIcon name="plus" />添加道侣
      </button>
    </div>
  </div>
  <div
    v-if="draft.mode !== 'simple'"
    class="cc-note cc-note--inline"
  >
    <CcIcon name="alert" />
    <span>当前模式不启用道侣。</span>
    <HelpHint label="道侣限制">
      普通与困难模式不能添加道侣，切回简单模式后可添加。仍可浏览道侣预设，但选用的内容会被跳过。
    </HelpHint>
  </div>
  <template v-if="draft.mode === 'simple'">
    <div
      v-if="draft.companions.length"
      class="cc-companion-tabs"
      role="group"
      aria-label="道侣列表"
    >
      <button
        v-for="(item, index) in draft.companions"
        :key="index"
        type="button"
        :aria-pressed="selected === index && !adding"
        @click="emit('select', index); adding = false; editing = false"
      >
        {{ item.name }}
      </button>
    </div>
    <div v-if="adding">
      <h3>添加道侣</h3>
      <NamedItemEditor
        kind="companion"
        :disabled="disabled"
        @save="save"
        @cancel="adding = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
    </div>
    <template v-else-if="selected !== undefined && draft.companions[selected]">
      <div class="cc-section-heading">
        <h3>{{ draft.companions[selected]!.name }}</h3>
        <div class="cc-item-actions">
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            @click="emit('field', 'companion')"
          >
            <CcIcon name="library" />道侣资料预设
          </button>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            :aria-label="editing ? '收起编辑' : `编辑${draft.companions[selected]!.name}`"
            @click="editing = !editing"
          >
            <CcIcon :name="editing ? 'chevron' : 'edit'" />{{ editing ? '收起' : '编辑' }}
          </button>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            :aria-label="`删除${draft.companions[selected]!.name}`"
            @click="emit('remove', selected)"
          >
            <CcIcon name="trash" />删除
          </button>
        </div>
      </div>
      <NamedItemEditor
        v-if="editing"
        :key="selected"
        kind="companion"
        :item="draft.companions[selected]"
        :disabled="disabled"
        @save="save"
        @cancel="editing = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
      <p
        v-else
        class="cc-prose"
      >
        {{ summarizeValue(draft.companions[selected]) }}
      </p>
    </template>
    <div
      v-else
      class="cc-empty cc-empty--compact"
    >
      <span aria-hidden="true">◇</span>
      <p>还没有道侣。</p>
      <p class="cc-muted">
        手动添加，或从道侣预设中选用。
      </p>
    </div>
  </template>
</template>
