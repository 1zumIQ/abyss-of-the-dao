<script setup lang="ts">
import { ref } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/catalog/versioning/cards';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';
import HelpHint from './HelpHint.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import RandomTools from './RandomTools.vue';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ add: [kind: 'techniques' | 'fortunes', item: Technique | Fortune]; replace: [kind: 'techniques' | 'fortunes', index: number, item: Technique | Fortune]; remove: [kind: 'techniques' | 'fortunes', index: number]; field: [field: 'protagonist.techniques' | 'protagonist.fortunes']; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const editor = ref<{ kind: 'techniques' | 'fortunes'; index?: number } | null>(null);
const error = ref('');
function save(item: Technique | Fortune | Companion) {
  if (!editor.value || !('description' in item)) return;
  const { kind, index } = editor.value;
  if (index !== undefined && props.draft.protagonist[kind].some((other, otherIndex) => otherIndex !== index && other.name === item.name)) { error.value = '已存在同名条目，请换一个名称，或编辑原有条目。'; return; }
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
      <h2>
        {{ kind === 'techniques' ? '功法' : '自选气运' }} <span class="cc-count">{{ draft.protagonist[kind].length }}</span>
        <HelpHint
          v-if="kind === 'fortunes' && draft.mode !== 'simple'"
          label="自选气运"
        >
          当前模式的气运通过下方原版抽取获得。仍可浏览气运预设，但添加时会被跳过。
        </HelpHint>
      </h2>
      <div class="cc-item-actions">
        <PresetButton
          :disabled="disabled"
          :label="`${kind === 'techniques' ? '功法' : '气运'}预设`"
          @click="emit('field', `protagonist.${kind}`)"
        />
        <button
          v-if="kind === 'techniques' || draft.mode === 'simple'"
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`添加${kind === 'techniques' ? '功法' : '气运'}`"
          @click="open(kind)"
        >
          <CcIcon name="plus" />添加
        </button>
      </div>
    </div>
    <p
      v-if="!draft.protagonist[kind].length && editor?.kind !== kind"
      class="cc-muted cc-list-empty"
    >
      {{ kind === 'techniques' ? '暂无功法' : '暂无自选气运，可使用原版抽取。' }}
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
          <CcIcon name="edit" />编辑
        </button>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`删除${item.name}`"
          @click="emit('remove', kind, index)"
        >
          <CcIcon name="trash" />删除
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
