<script setup lang="ts">
import { computed, ref } from 'vue';
import { getOpeningAtomicValue, type AtomicField } from '@daoyuan/catalog/opening/directory';
import type { Mode } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDirectoryClientState } from '../directory/client';
import CcIcon from './CcIcon.vue';
import DirectoryStatus from './DirectoryStatus.vue';
import PresetValueDetails from './PresetValueDetails.vue';
import { atomicLabels, summarizeValue } from './fields';
const props = defineProps<{ state: OpeningDirectoryClientState; step: number; mode: Mode; field: AtomicField; targetName?: string; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [field: AtomicField, value: unknown]; refresh: []; access: [] }>();
const search = ref('');
const candidates = computed(() => {
  const directory = props.state.directory;
  if (!directory) return [];
  const fields: AtomicField[] = [props.field];
  if (props.field.startsWith('companion.')) {
    const name = props.field.slice('companion.'.length);
    fields.push(`companions.${name}` as AtomicField);
    if (['name', 'gender', 'race', 'appearance', 'realm'].includes(name)) fields.push(`protagonist.${name}` as AtomicField);
  }
  return fields.flatMap((field) => (directory.data.atoms[field] ?? []).map((coordinate) => {
    const index = typeof coordinate === 'number' ? coordinate : coordinate.presetIndex;
    const preset = directory.data.presets[index]!;
    const source = directory.data.sources[preset.source]!;
    const value = getOpeningAtomicValue(directory, field, coordinate);
    const summary = summarizeValue(value);
    const title = value && typeof value === 'object' && 'name' in value && typeof value.name === 'string' ? value.name : typeof value === 'string' ? (value.length > 80 ? preset.displayName : value) : props.field === 'opening' ? (value && typeof value === 'object' && 'kind' in value && value.kind === 'fixed' ? '固定开场' : '情景生成') : preset.displayName;
    return { key: `${field}:${index}:${typeof coordinate === 'number' ? '' : coordinate.itemIndex}`, preset, source, value, title, summary };
  })).filter((candidate) => `${candidate.title} ${candidate.summary} ${candidate.preset.displayName} ${candidate.source.displayName}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));
});
const adds = computed(() => ['protagonist.techniques', 'protagonist.fortunes', 'companions'].includes(props.field));
const limitation = computed(() => props.mode === 'simple' ? '' : props.field === 'protagonist.spiritRoot' ? '当前模式的灵根须随机抽取，选用的灵根不会生效。' : props.field === 'protagonist.fortunes' ? '当前模式的气运只能通过原版抽取，添加的气运不会生效。' : props.field.startsWith('companion') || props.step === 2 ? '当前模式不能添加道侣，选用的内容不会生效。' : '');
</script>

<template>
  <section
    class="cc-picker"
    aria-label="字段预设目录"
  >
    <p
      v-if="step === 2 && field !== 'companions'"
      class="cc-target"
    >
      <CcIcon name="edit" />
      <template v-if="targetName">
        填入到：<strong>{{ targetName }}</strong>
      </template>
      <template v-else>
        请先在道侣列表中选择一位
      </template>
    </p>
    <label class="cc-search">
      <CcIcon name="search" />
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
      class="cc-note cc-note--inline"
    >
      <CcIcon name="alert" />
      <span>{{ limitation }}</span>
    </p>
    <p
      v-if="state.directory && !candidates.length"
      class="cc-picker__empty"
    >
      {{ search ? '没有匹配的选项，换个关键词试试。' : '目录里还没有这类预设，可以直接手动填写。' }}
    </p>
    <article
      v-for="candidate in candidates"
      :key="candidate.key"
      class="cc-candidate"
      :aria-label="candidate.title"
    >
      <header class="cc-candidate__header">
        <div class="cc-candidate__title">
          <h2>{{ candidate.title }}</h2>
          <p class="cc-meta cc-candidate__origin">
            <span class="cc-meta__label">出自</span>
            <span class="cc-meta__value">{{ candidate.preset.displayName }}</span>
          </p>
        </div>
        <button
          type="button"
          class="cc-button cc-button--primary"
          :disabled="disabled"
          :aria-label="`${adds ? '添加' : '选用'}${candidate.title}，来自${candidate.source.displayName}的${candidate.preset.displayName}`"
          @click="emit('select', field, candidate.value)"
        >
          <CcIcon
            v-if="adds"
            name="plus"
          />{{ adds ? '添加' : '选用' }}
        </button>
      </header>
      <div class="cc-candidate__source">
        <p class="cc-meta">
          <span class="cc-meta__label">来源</span>
          <a
            :href="sourceUrl(candidate.source.packageId, candidate.source.version)"
            target="_blank"
            rel="noopener noreferrer"
          >{{ candidate.source.displayName }}</a>
          <span class="cc-meta__version">{{ candidate.source.version }}</span>
        </p>
      </div>
      <div class="cc-candidate__body">
        <PresetValueDetails
          v-if="candidate.value !== candidate.title"
          :value="candidate.value"
          :omit="['name']"
          :label="atomicLabels[field]"
          collapse-long-text
        />
      </div>
    </article>
    <div class="cc-gallery__footer">
      <span>共 {{ candidates.length }} 项</span>
      <button
        type="button"
        class="cc-text-button"
        :disabled="state.status === 'loading'"
        @click="emit('refresh')"
      >
        <CcIcon name="refresh" />刷新
      </button>
    </div>
  </section>
</template>
