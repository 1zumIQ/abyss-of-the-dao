<script setup lang="ts">
import { computed, ref } from 'vue';
import type { OpeningPresetData } from '@daoyuan/catalog/opening/contracts';
import { getOpeningDirectoryPreset } from '@daoyuan/catalog/opening/directory';
import type { OpeningDirectoryClientState } from '../directory/client';
import { modeLabels, summarizeValue } from './fields';
import CcIcon from './CcIcon.vue';
import DirectoryStatus from './DirectoryStatus.vue';
import PresetValueDetails from './PresetValueDetails.vue';
const props = defineProps<{ state: OpeningDirectoryClientState; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [preset: OpeningPresetData]; refresh: []; access: [] }>();
const scope = ref<'complete' | 'partial'>('complete');
const search = ref('');
const expanded = ref(new Set<string>());
const all = computed(() => props.state.directory?.data.presets ?? []);
const filtered = computed(() => all.value.filter((preset) => {
  const source = props.state.directory?.data.sources[preset.source];
  return preset.scope === scope.value && `${preset.displayName} ${summarizeValue(preset.values.protagonist)} ${(preset.values.companions ?? []).map(summarizeValue).join(' ')} ${source?.displayName ?? ''} ${source?.packageId ?? ''}`.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase());
}));
function toggle(key: string) { const next = new Set(expanded.value); if (next.has(key)) next.delete(key); else next.add(key); expanded.value = next; }
function identityOf(preset: OpeningPresetData) {
  return [preset.values.protagonist?.name, preset.values.protagonist?.race, preset.values.protagonist?.gender, preset.values.protagonist?.realm].filter(Boolean).join(' · ');
}
function summaryOf(preset: OpeningPresetData) {
  if (preset.values.opening) return preset.values.opening.kind === 'fixed' ? preset.values.opening.text : preset.values.opening.scene;
  return preset.values.protagonist?.identity || preset.values.protagonist?.appearance
    || (preset.scope === 'partial' ? preset.values.companion?.backstory || preset.values.companion?.personality || '' : '');
}
</script>

<template>
  <section
    class="cc-gallery"
    aria-label="完整开局与局部组合"
  >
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
        <CcIcon name="search" />
        <input
          v-model="search"
          type="search"
          aria-label="搜索预设"
          placeholder="搜索预设、人物或来源…"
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
      <h2>还没有已发布的预设</h2>
      <p>返回后可以直接手动填写。</p>
    </div>
    <p
      v-else-if="state.directory && !filtered.length"
      class="cc-empty"
    >
      {{ search ? '没有匹配的预设，换个关键词试试。' : `当前还没有${scope === 'complete' ? '完整开局' : '局部组合'}预设。` }}
    </p>
    <article
      v-for="preset in filtered"
      :key="`${preset.source}:${preset.entryId}`"
      class="cc-preset"
      :aria-label="preset.displayName"
    >
      <header class="cc-preset__header">
        <p class="cc-eyebrow">
          {{ preset.scope === 'complete' ? `${modeLabels[preset.values.mode]}模式` : '局部组合 · 不改变当前模式' }}
        </p>
        <div class="cc-source">
          <a
            :href="sourceUrl(state.directory!.data.sources[preset.source]!.packageId, state.directory!.data.sources[preset.source]!.version)"
            :title="`${state.directory!.data.sources[preset.source]!.displayName} ${state.directory!.data.sources[preset.source]!.version}`"
            aria-label="查看来源"
            target="_blank"
            rel="noopener noreferrer"
          >
            <CcIcon name="external" />
            <span class="cc-source__name">{{ state.directory!.data.sources[preset.source]!.displayName }}</span>
          </a>
          <span class="cc-meta__version">{{ state.directory!.data.sources[preset.source]!.version }}</span>
        </div>
      </header>
      <div class="cc-preset__identity">
        <h2>{{ preset.displayName }}</h2>
        <p v-if="identityOf(preset) && !expanded.has(`${preset.source}:${preset.entryId}`)">
          {{ identityOf(preset) }}
        </p>
        <p
          v-else-if="preset.scope === 'partial' && preset.values.companion"
          class="cc-muted"
        >
          应用到当前道侣
        </p>
        <p class="cc-muted">
          {{ preset.values.protagonist?.techniques?.length ?? 0 }} 门功法 · {{ preset.values.protagonist?.fortunes?.length ?? 0 }} 项气运 · {{ preset.values.companions?.length ?? 0 }} 位道侣
        </p>
      </div>
      <div
        v-if="summaryOf(preset) && !expanded.has(`${preset.source}:${preset.entryId}`)"
        class="cc-preset__story"
      >
        <p class="cc-clamp">
          {{ summaryOf(preset) }}
        </p>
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
          class="cc-text-button cc-details-toggle"
          :aria-expanded="expanded.has(`${preset.source}:${preset.entryId}`)"
          @click="toggle(`${preset.source}:${preset.entryId}`)"
        >
          <CcIcon name="chevron" />详情
        </button>
      </div>
      <div
        v-if="expanded.has(`${preset.source}:${preset.entryId}`)"
        class="cc-preset__details"
      >
        <section v-if="preset.values.protagonist">
          <h3>人物资料</h3>
          <PresetValueDetails
            :value="preset.values.protagonist"
          />
        </section>
        <section
          v-for="technique in preset.values.protagonist?.techniques"
          :key="`technique:${technique.name}`"
        >
          <h3>功法 · {{ technique.name }}</h3>
          <PresetValueDetails
            :value="technique"
            :omit="['name']"
          />
        </section>
        <section
          v-for="fortune in preset.values.protagonist?.fortunes"
          :key="`fortune:${fortune.name}`"
        >
          <h3>气运 · {{ fortune.name }}</h3>
          <PresetValueDetails
            :value="fortune"
            :omit="['name']"
          />
        </section>
        <section
          v-for="companion in preset.values.companions"
          :key="`companion:${companion.name}`"
        >
          <h3>道侣 · {{ companion.name }}</h3>
          <PresetValueDetails
            :value="companion"
            :omit="['name']"
          />
        </section>
        <section v-if="preset.scope === 'partial' && preset.values.companion">
          <h3>应用到当前道侣</h3>
          <PresetValueDetails :value="preset.values.companion" />
        </section>
        <section v-if="preset.values.opening">
          <PresetValueDetails :value="preset.values.opening" />
        </section>
      </div>
    </article>
    <footer class="cc-gallery__footer">
      <span>共 {{ all.length }} 份 · 显示 {{ filtered.length }} 份</span>
      <button
        type="button"
        class="cc-text-button"
        :disabled="state.status === 'loading'"
        @click="emit('refresh')"
      >
        <CcIcon name="refresh" />{{ state.status === 'loading' ? '正在刷新…' : '刷新' }}
      </button>
    </footer>
  </section>
</template>
