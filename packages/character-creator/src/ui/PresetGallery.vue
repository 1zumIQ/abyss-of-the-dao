<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import ShowMore from './ShowMore.vue';
import { usePaged } from './paged';
import type { OpeningPresetData } from '@daoyuan/domain/opening/contracts';
import { getOpeningDirectoryPreset } from '@daoyuan/domain/opening/directory';
import type { OpeningDirectoryClientState } from '../directory/client';
import { modeLabels, summarizeValue } from './fields';
import CcIcon from './CcIcon.vue';
import DirectoryStatus from './DirectoryStatus.vue';
import EmptyState from './EmptyState.vue';
import PresetValueDetails from './PresetValueDetails.vue';
const props = defineProps<{ state: OpeningDirectoryClientState; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [preset: OpeningPresetData]; refresh: []; access: [] }>();
const scope = ref<'complete' | 'partial'>('complete');
const search = ref('');
const expanded = ref(new Set<string>());
const all = computed(() => props.state.directory?.data.presets ?? []);
/** Each preset's searched text, lowercased once per directory rather than per keystroke. */
const searchTexts = computed(() => new Map(all.value.map((preset) => {
  const source = props.state.directory?.data.sources[preset.source];
  return [preset, `${preset.displayName} ${summarizeValue(preset.values.protagonist)} ${(preset.values.companions ?? []).map(summarizeValue).join(' ')} ${preset.scope === 'partial' && preset.values.companion ? summarizeValue(preset.values.companion) : ''} ${source?.displayName ?? ''} ${source?.packageId ?? ''}`.toLocaleLowerCase()] as const;
})));
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return all.value.filter((preset) => preset.scope === scope.value && searchTexts.value.get(preset)!.includes(query));
});
const { visible, remaining, size, more } = usePaged(filtered, [search, scope], 20);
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
    :aria-label="ccText('Complete openings and partial combinations')"
  >
    <div class="cc-gallery__tools">
      <div
        class="c-segmented c-segmented--fill"
        role="group"
        :aria-label="ccText('Preset type')"
      >
        <button
          type="button"
          class="c-segmented__item"
          :aria-pressed="scope === 'complete'"
          @click="scope = 'complete'"
        >
          {{ ccText('Complete opening') }}
        </button>
        <button
          type="button"
          class="c-segmented__item"
          :aria-pressed="scope === 'partial'"
          @click="scope = 'partial'"
        >
          {{ ccText('Partial combination') }}
        </button>
      </div>
      <label class="cc-search">
        <CcIcon name="search" />
        <input
          v-model="search"
          type="search"
          :aria-label="ccText('Search presets')"
          :placeholder="ccText('Search presets, characters, or sources…')"
        >
      </label>
    </div>
    <DirectoryStatus
      :state="state"
      @retry="emit('refresh')"
      @access="emit('access')"
    />
    <EmptyState
      v-if="state.directory && !all.length"
      icon="library"
      :title="ccText('No published presets yet')"
      :text="ccText('Return to enter values manually.')"
    />
    <EmptyState
      v-else-if="state.directory && !filtered.length"
      :icon="search ? 'search' : 'library'"
      :text="search ? ccText('No matching presets. Try another search.') : scope === 'complete' ? ccText('No complete opening presets yet.') : ccText('No partial combination presets yet.')"
    />
    <article
      v-for="preset in visible"
      :key="`${preset.source}:${preset.entryId}`"
      class="cc-preset"
      :aria-label="preset.displayName"
    >
      <header class="cc-preset__header">
        <p class="cc-eyebrow">
          {{ preset.scope === 'complete' ? ccText('{mode} mode', { mode: modeLabels[preset.values.mode] }) : ccText('Partial combination · keeps current mode') }}
        </p>
        <div class="cc-source">
          <a
            :href="sourceUrl(state.directory!.data.sources[preset.source]!.packageId, state.directory!.data.sources[preset.source]!.version)"
            :title="`${state.directory!.data.sources[preset.source]!.displayName} ${state.directory!.data.sources[preset.source]!.version}`"
            :aria-label="ccText('View source')"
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
          {{ ccText('Apply to current companion') }}
        </p>
        <p class="cc-muted">
          {{ preset.values.protagonist?.techniques?.length ?? 0 }} {{ ccText('techniques ·') }} {{ preset.values.protagonist?.fortunes?.length ?? 0 }} {{ ccText('fortunes ·') }} {{ preset.values.companions?.length ?? 0 }} {{ ccText('companions') }}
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
          {{ preset.scope === 'complete' ? ccText('Load opening') : ccText('Apply combination') }}
        </button>
        <button
          type="button"
          class="cc-button cc-button--outline cc-button--sm"
          :aria-expanded="expanded.has(`${preset.source}:${preset.entryId}`)"
          @click="toggle(`${preset.source}:${preset.entryId}`)"
        >
          {{ ccText('Details') }}<CcIcon
            class="cc-chevron"
            name="chevron"
          />
        </button>
      </div>
      <div
        v-if="expanded.has(`${preset.source}:${preset.entryId}`)"
        class="cc-preset__details"
      >
        <section v-if="preset.values.protagonist">
          <h3>{{ ccText('Character profile') }}</h3>
          <PresetValueDetails
            :value="preset.values.protagonist"
          />
        </section>
        <section
          v-for="technique in preset.values.protagonist?.techniques"
          :key="`technique:${technique.name}`"
        >
          <h3>{{ ccText('Techniques ·') }} {{ technique.name }}</h3>
          <PresetValueDetails
            :value="technique"
            :omit="['name']"
          />
        </section>
        <section
          v-for="fortune in preset.values.protagonist?.fortunes"
          :key="`fortune:${fortune.name}`"
        >
          <h3>{{ ccText('Fortunes ·') }} {{ fortune.name }}</h3>
          <PresetValueDetails
            :value="fortune"
            :omit="['name']"
          />
        </section>
        <section
          v-for="companion in preset.values.companions"
          :key="`companion:${companion.name}`"
        >
          <h3>{{ ccText('Companions ·') }} {{ companion.name }}</h3>
          <PresetValueDetails
            :value="companion"
            :omit="['name']"
          />
        </section>
        <section v-if="preset.scope === 'partial' && preset.values.companion">
          <h3>{{ ccText('Apply to current companion') }}</h3>
          <PresetValueDetails :value="preset.values.companion" />
        </section>
        <section v-if="preset.values.opening">
          <PresetValueDetails :value="preset.values.opening" />
        </section>
      </div>
    </article>
    <ShowMore
      v-if="remaining > 0"
      :shown="visible.length"
      :total="filtered.length"
      :step="size"
      @more="more"
    />
    <footer class="cc-gallery__footer">
      <span>{{ ccText('Presets shown: {shown} / {total}', { shown: filtered.length, total: all.length }) }}</span>
      <button
        type="button"
        class="cc-text-button"
        :disabled="state.status === 'loading'"
        @click="emit('refresh')"
      >
        <CcIcon name="refresh" />{{ state.status === 'loading' ? ccText('Refreshing…') : ccText('Refresh') }}
      </button>
    </footer>
  </section>
</template>
