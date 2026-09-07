<script setup lang="ts">
import { ref } from 'vue';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import NamedItemEditor from './NamedItemEditor.vue';
import RandomTools from './RandomTools.vue';
const props = defineProps<{ draft: OpeningDraft; version: '5.2.0' | '5.3.0'; disabled: boolean }>();
const emit = defineEmits<{ add: [kind: 'techniques' | 'fortunes', item: Technique | Fortune]; replace: [kind: 'techniques' | 'fortunes', index: number, item: Technique | Fortune]; remove: [kind: 'techniques' | 'fortunes', index: number]; field: [field: 'protagonist.techniques' | 'protagonist.fortunes']; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const editor = ref<{ kind: 'techniques' | 'fortunes'; index?: number } | null>(null);
const error = ref('');
function save(item: Technique | Fortune | Companion) {
  if (!editor.value || !('description' in item)) return;
  const { kind, index } = editor.value;
  if (index !== undefined && props.draft.protagonist[kind].some((other, otherIndex) => otherIndex !== index && other.name === item.name)) { error.value = '已有同名条目，请使用另一个名称，或返回列表编辑原条目。'; return; }
  if (index === undefined) emit('add', kind, item); else emit('replace', kind, index, item);
  editor.value = null; error.value = '';
}
function open(kind: 'techniques' | 'fortunes', index?: number) { editor.value = { kind, index }; error.value = ''; }
</script>

<template>
  <section
    v-for="kind in ['techniques', 'fortunes'] as const"
    :key="kind"
    class="cc-list-section"
  >
    <div class="cc-section-heading">
      <div>
        <h2>
          {{ kind === 'techniques' ? '功法' : '手动气运' }} <span class="cc-count">{{ draft.protagonist[kind].length }}</span>
        </h2>
      </div>
      <div class="cc-item-actions">
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          @click="emit('field', `protagonist.${kind}`)"
        >
          从工坊添加{{ kind === 'techniques' ? '功法' : '气运' }} ↗
        </button>
        <button
          v-if="kind === 'techniques' || draft.mode === 'simple'"
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          @click="open(kind)"
        >
          ＋ 添加{{ kind === 'techniques' ? '功法' : '气运' }}
        </button>
      </div>
    </div>
    <p
      v-if="kind === 'fortunes' && draft.mode !== 'simple'"
      class="cc-note"
    >
      当前模式的气运来自下方原版抽取。Workshop 气运仍可浏览，选用时会说明跳过原因。
    </p>
    <p
      v-else-if="!draft.protagonist[kind].length && editor?.kind !== kind"
      class="cc-muted cc-list-empty"
    >
      {{ kind === 'techniques' ? '还未习得功法。自己写一门，或从预设中选择。' : '暂无手动气运，也可以只使用原版随机。' }}
    </p>
    <article
      v-for="(item, index) in draft.protagonist[kind]"
      :key="`${kind}:${index}`"
      class="cc-list-item"
    >
      <div>
        <h3>{{ item.name }}</h3>
        <p class="cc-prose">
          {{ item.description }}
        </p>
        <p
          v-if="'proficiency' in item && item.proficiency !== undefined"
          class="cc-muted"
        >
          熟练度 {{ item.proficiency }}%
        </p>
      </div>
      <div class="cc-item-actions">
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`编辑${item.name}`"
          @click="open(kind, index)"
        >
          编辑
        </button>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`删除${item.name}`"
          @click="emit('remove', kind, index)"
        >
          删除
        </button>
      </div>
    </article>
    <div v-if="editor?.kind === kind">
      <NamedItemEditor
        :key="`${kind}:${editor.index ?? 'new'}`"
        :kind="kind === 'techniques' ? 'technique' : 'fortune'"
        :item="editor.index === undefined ? undefined : draft.protagonist[kind][editor.index]"
        :disabled="disabled"
        @save="save"
        @cancel="editor = null"
      />
      <p
        v-if="error"
        class="cc-error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </section>
  <RandomTools
    :draft="draft"
    :version="version"
    kind="fortune"
    :disabled="disabled"
    @change="(next, rolled) => emit('random', next, rolled)"
    @error="emit('error', $event)"
  />
</template>
