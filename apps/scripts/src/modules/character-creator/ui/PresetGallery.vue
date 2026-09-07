<script setup lang="ts">
import { computed, ref } from 'vue';
import type { OpeningPresetData } from '@daoyuan/catalog/opening/contracts';
import { getOpeningDirectoryPreset } from '@daoyuan/catalog/opening/directory';
import type { OpeningDirectoryClientState } from '../directory/client';
import { modeLabels, summarizeValue } from './fields';
import DirectoryStatus from './DirectoryStatus.vue';
const props = defineProps<{ state: OpeningDirectoryClientState; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [preset: OpeningPresetData]; create: []; refresh: []; access: [] }>();
const scope = ref<'complete' | 'partial'>('complete');
const search = ref('');
const expanded = ref(new Set<string>());
const all = computed(() => props.state.directory?.data.presets ?? []);
const filtered = computed(() => all.value.filter((preset) => {
  const source = props.state.directory?.data.sources[preset.source];
  return preset.scope === scope.value && `${preset.displayName} ${summarizeValue(preset.values.protagonist)} ${(preset.values.companions ?? []).map(summarizeValue).join(' ')} ${source?.displayName ?? ''} ${source?.packageId ?? ''}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase());
}));
function toggle(key: string) { const next = new Set(expanded.value); if (next.has(key)) next.delete(key); else next.add(key); expanded.value = next; }
</script>

<template>
  <section
    class="cc-gallery"
    aria-labelledby="cc-gallery-heading"
  >
    <div class="cc-gallery__intro">
      <h1 id="cc-gallery-heading">
        预设广场
      </h1>
      <p>选一段来处，继续写自己的故事。</p>
      <button
        type="button"
        class="cc-text-button"
        @click="emit('create')"
      >
        自由创建 <span aria-hidden="true">↗</span>
      </button>
    </div>
    <div class="cc-gallery__tools">
      <div
        class="cc-segmented"
        role="group"
        aria-label="预设类型"
      >
        <button
          type="button"
          :aria-pressed="scope === 'complete'"
          @click="scope = 'complete'"
        >
          完整开局
        </button>
        <button
          type="button"
          :aria-pressed="scope === 'partial'"
          @click="scope = 'partial'"
        >
          局部组合
        </button>
      </div>
      <label class="cc-search">
        <span aria-hidden="true">⌕</span>
        <input
          v-model="search"
          type="search"
          aria-label="搜索预设、人物或来源 MOD"
          placeholder="搜索预设、人物或来源 MOD"
        >
      </label>
    </div>
    <DirectoryStatus
      :state="state"
      @retry="emit('refresh')"
      @access="emit('access')"
    />
    <div
      v-if="state.directory && !all.length"
      class="cc-empty"
    >
      <span aria-hidden="true">◇</span>
      <h2>还没有发布的开局预设</h2>
      <p>从自由创建开始，写下你自己的仙缘。</p>
      <button
        type="button"
        class="cc-button cc-button--primary"
        @click="emit('create')"
      >
        自由创建
      </button>
    </div>
    <p
      v-else-if="state.directory && !filtered.length"
      class="cc-empty"
    >
      {{ search ? '没有找到匹配的预设，试试人物名或来源 MOD。' : `当前暂无${scope === 'complete' ? '完整开局' : '局部组合'}。` }}
    </p>
    <article
      v-for="preset in filtered"
      :key="`${preset.source}:${preset.entryId}`"
      class="cc-preset"
    >
      <div class="cc-preset__identity">
        <p class="cc-eyebrow">
          {{ preset.scope === 'complete' ? modeLabels[preset.values.mode] : '局部组合 · 保留当前模式' }}
        </p>
        <h2>{{ preset.displayName }}</h2>
        <p>{{ [preset.values.protagonist?.name, preset.values.protagonist?.race, preset.values.protagonist?.identity].filter(Boolean).join(' · ') || (preset.scope === 'partial' && preset.values.companion ? '当前道侣的局部设定' : '为这段仙缘添一笔') }}</p>
        <p class="cc-muted">
          {{ preset.values.protagonist?.techniques?.length ?? 0 }} 门功法 · {{ preset.values.protagonist?.fortunes?.length ?? 0 }} 项气运 · {{ preset.values.companions?.length ?? 0 }} 位同行
        </p>
      </div>
      <div class="cc-preset__story">
        <p class="cc-clamp">
          {{ preset.values.opening ? summarizeValue(preset.values.opening) : summarizeValue(preset.values.protagonist) || (preset.scope === 'partial' ? summarizeValue(preset.values.companion) : '') || '载入后，可继续逐项完善设定。' }}
        </p>
        <div class="cc-source">
          <span>{{ state.directory?.data.sources[preset.source]?.displayName }} · {{ state.directory?.data.sources[preset.source]?.version }}</span>
          <a
            :href="sourceUrl(state.directory!.data.sources[preset.source]!.packageId, state.directory!.data.sources[preset.source]!.version)"
            target="_blank"
            rel="noopener noreferrer"
          >查看来源</a>
        </div>
      </div>
      <div class="cc-preset__actions">
        <button
          type="button"
          class="cc-button cc-button--primary"
          :disabled="disabled"
          @click="emit('select', getOpeningDirectoryPreset(state.directory!, all.indexOf(preset)))"
        >
          {{ preset.scope === 'complete' ? '载入开局' : '应用组合' }}
        </button>
        <button
          type="button"
          class="cc-text-button"
          :aria-expanded="expanded.has(`${preset.source}:${preset.entryId}`)"
          @click="toggle(`${preset.source}:${preset.entryId}`)"
        >
          {{ expanded.has(`${preset.source}:${preset.entryId}`) ? '收起详情' : '查看详情' }}
        </button>
      </div>
      <div
        v-if="expanded.has(`${preset.source}:${preset.entryId}`)"
        class="cc-preset__details"
      >
        <p v-if="preset.values.protagonist">
          <strong>人物设定</strong>
          <br>{{ summarizeValue(preset.values.protagonist) }}
        </p>
        <p
          v-for="technique in preset.values.protagonist?.techniques"
          :key="`technique:${technique.name}`"
        >
          <strong>{{ technique.name }}</strong> · {{ technique.description }}<span v-if="technique.proficiency !== undefined"> · 熟练度 {{ technique.proficiency }}%</span>
        </p>
        <p
          v-for="fortune in preset.values.protagonist?.fortunes"
          :key="`fortune:${fortune.name}`"
        >
          <strong>{{ fortune.name }}</strong> · {{ fortune.description }}
        </p>
        <p
          v-for="companion in preset.values.companions"
          :key="`companion:${companion.name}`"
        >
          <strong>同行之人</strong> · {{ summarizeValue(companion) }}
        </p>
        <p v-if="preset.scope === 'partial' && preset.values.companion">
          <strong>当前道侣</strong> · {{ summarizeValue(preset.values.companion) }}
        </p>
        <p
          v-if="preset.values.opening"
          class="cc-prose"
        >
          {{ summarizeValue(preset.values.opening) }}
        </p>
      </div>
    </article>
    <footer class="cc-gallery__footer">
      <span>共 {{ all.length }} 份预设 · 当前显示 {{ filtered.length }} 份</span>
      <button
        type="button"
        class="cc-text-button"
        :disabled="state.status === 'loading'"
        @click="emit('refresh')"
      >
        {{ state.status === 'loading' ? '正在刷新…' : '刷新目录' }}
      </button>
    </footer>
  </section>
</template>
