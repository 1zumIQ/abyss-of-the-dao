<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { getOpeningAtomicValue, type AtomicField } from '@daoyuan/catalog/opening/directory';
import type { Mode } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDirectoryClientState } from '../directory/client';
import DirectoryStatus from './DirectoryStatus.vue';
import { atomicLabels, stepCategories, summarizeValue } from './fields';
const props = defineProps<{ state: OpeningDirectoryClientState; step: number; mode: Mode; field: AtomicField; targetName?: string; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [field: AtomicField, value: unknown]; category: [field: AtomicField]; refresh: []; access: [] }>();
const search = ref('');
const expanded = ref(false);
watch(() => props.field, () => { search.value = ''; expanded.value = false; });
const candidates = computed(() => {
  const directory = props.state.directory;
  if (!directory) return [];
  return (directory.data.atoms[props.field] ?? []).map((coordinate) => {
    const index = typeof coordinate === 'number' ? coordinate : coordinate.presetIndex;
    const preset = directory.data.presets[index]!;
    const source = directory.data.sources[preset.source]!;
    const value = getOpeningAtomicValue(directory, props.field, coordinate);
    const summary = summarizeValue(value);
    const title = value && typeof value === 'object' && 'name' in value && typeof value.name === 'string' ? value.name : typeof value === 'string' ? (value.length > 80 ? `${atomicLabels[props.field] ?? '设定'}片段` : value) : props.field === 'opening' ? (value && typeof value === 'object' && 'kind' in value && value.kind === 'fixed' ? '固定开场' : '情景生成') : preset.displayName;
    return { key: `${index}:${typeof coordinate === 'number' ? '' : coordinate.itemIndex}`, preset, source, value, title, summary };
  }).filter((candidate) => `${candidate.title} ${candidate.summary} ${candidate.preset.displayName} ${candidate.source.displayName}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
});
const visible = computed(() => expanded.value ? candidates.value : candidates.value.slice(0, 5));
const adds = computed(() => ['protagonist.techniques', 'protagonist.fortunes', 'companions'].includes(props.field));
const limitation = computed(() => props.mode === 'simple' ? '' : props.field === 'protagonist.spiritRoot' ? '当前模式须抽取灵根，选用时将跳过。' : props.field === 'protagonist.fortunes' ? '当前模式只允许原版抽取气运，选用时将跳过。' : props.field.startsWith('companion') || props.step === 2 ? '当前模式不允许道侣，选用时将跳过。' : '');
function categoryLabel(field: AtomicField) {
  return `${atomicLabels[field] ?? field}${field.startsWith('companions.') ? ' · 完整道侣来源' : field.startsWith('companion.') ? ' · 局部来源' : props.step === 2 && field.startsWith('protagonist.') ? ' · 通用人物来源' : ''}`;
}
</script>

<template>
  <aside
    class="cc-picker"
    aria-labelledby="cc-picker-heading"
  >
    <h2 id="cc-picker-heading">
      从预设中选择
    </h2>
    <label class="cc-picker__category">
      <span>当前分类</span>
      <select
        :value="field"
        aria-label="预设字段类别"
        @change="emit('category', ($event.target as HTMLSelectElement).value as AtomicField)"
      >
        <option
          v-for="category in stepCategories[step]"
          :key="category"
          :value="category"
        >{{ categoryLabel(category) }}</option>
      </select>
    </label>
    <p
      v-if="step === 2"
      class="cc-muted"
    >
      应用到：{{ targetName || '请先添加并选择一位道侣' }}
    </p>
    <label class="cc-search">
      <span aria-hidden="true">⌕</span>
      <input
        v-model="search"
        type="search"
        :aria-label="`搜索${atomicLabels[field] ?? '预设'}`"
        :placeholder="`搜索${atomicLabels[field] ?? '预设'}或来源…`"
      >
    </label>
    <DirectoryStatus
      :state="state"
      @retry="emit('refresh')"
      @access="emit('access')"
    />
    <p
      v-if="limitation"
      class="cc-note"
    >
      {{ limitation }}
    </p>
    <p
      v-if="state.directory && !candidates.length"
      class="cc-picker__empty"
    >
      {{ search ? '没有匹配的选项，换个词试试。' : '目录中还没有这类内容，你可以直接填写。' }}
    </p>
    <article
      v-for="candidate in visible"
      :key="candidate.key"
      class="cc-candidate"
    >
      <div class="cc-candidate__body">
        <h3>{{ candidate.title }}</h3>
        <details v-if="candidate.summary !== candidate.title && candidate.summary.length > 110">
          <summary class="cc-muted">
            {{ candidate.summary.slice(0, 80) }}…
          </summary>
          <p class="cc-prose">
            {{ candidate.summary }}
          </p>
        </details>
        <p
          v-else-if="candidate.summary !== candidate.title"
          class="cc-muted"
        >
          {{ candidate.summary }}
        </p>
        <p class="cc-candidate__parent">
          所属 <span>{{ candidate.preset.displayName }}</span>
        </p>
        <p class="cc-candidate__source">
          来源 <a
            :href="sourceUrl(candidate.source.packageId, candidate.source.version)"
            target="_blank"
            rel="noopener noreferrer"
          >{{ candidate.source.displayName }}</a>
          <small>{{ candidate.source.version }}</small>
        </p>
      </div>
      <button
        type="button"
        class="cc-button cc-button--primary"
        :disabled="disabled"
        :aria-label="`${adds ? '添加' : '选用'}${candidate.title}，来自${candidate.source.displayName}的${candidate.preset.displayName}`"
        @click="emit('select', field, candidate.value)"
      >
        {{ adds ? '添加' : '选用' }}
      </button>
    </article>
    <button
      v-if="!expanded && candidates.length > 5"
      type="button"
      class="cc-text-button cc-picker__more"
      @click="expanded = true"
    >
      浏览更多 · 共 {{ candidates.length }} 项 <span aria-hidden="true">↓</span>
    </button>
    <button
      v-else-if="expanded && candidates.length > 5"
      type="button"
      class="cc-text-button cc-picker__more"
      @click="expanded = false"
    >
      收起列表 <span aria-hidden="true">↑</span>
    </button>
  </aside>
</template>
