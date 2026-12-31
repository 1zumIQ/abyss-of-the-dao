<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import { getOpeningAtomicValue, type AtomicField } from '@daoyuan/domain/opening/directory';
import { OPENING_SHARED_PROFILE_FIELDS } from '@daoyuan/rules/opening';
import type { Mode } from '@daoyuan/domain/opening/contracts';
import type { OpeningDirectoryClientState } from '../directory/client';
import CcIcon from './CcIcon.vue';
import DirectoryStatus from './DirectoryStatus.vue';
import EmptyState from './EmptyState.vue';
import PresetValueDetails from './PresetValueDetails.vue';
import ShowMore from './ShowMore.vue';
import { usePaged } from './paged';
import { atomicLabels, summarizeValue } from './fields';
const props = defineProps<{ state: OpeningDirectoryClientState; step: number; mode: Mode; field: AtomicField; targetName?: string; disabled: boolean; sourceUrl: (packageId: string, version: string) => string }>();
const emit = defineEmits<{ select: [field: AtomicField, value: unknown]; refresh: []; access: [] }>();
const search = ref('');
/** Every candidate of the field with its searched text, lowercased once per directory and field. */
const searchableCandidates = computed(() => {
  const directory = props.state.directory;
  if (!directory) return [];
  const fields: AtomicField[] = [props.field];
  if (props.field.startsWith('companion.')) {
    const name = props.field.slice('companion.'.length);
    fields.push(`companions.${name}` as AtomicField);
    if (OPENING_SHARED_PROFILE_FIELDS.has(name)) fields.push(`protagonist.${name}` as AtomicField);
  }
  return fields.flatMap((field) => (directory.data.atoms[field] ?? []).map((coordinate) => {
    const index = typeof coordinate === 'number' ? coordinate : coordinate.presetIndex;
    const preset = directory.data.presets[index]!;
    const source = directory.data.sources[preset.source]!;
    const value = getOpeningAtomicValue(directory, field, coordinate);
    const summary = summarizeValue(value);
    const title = value && typeof value === 'object' && 'name' in value && typeof value.name === 'string' ? value.name : typeof value === 'string' ? (value.length > 80 ? preset.displayName : value) : props.field === 'opening' ? (value && typeof value === 'object' && 'kind' in value && value.kind === 'fixed' ? ccText('Fixed opening') : ccText('Generated opening')) : preset.displayName;
    const candidate = { key: `${field}:${index}:${typeof coordinate === 'number' ? '' : coordinate.itemIndex}`, preset, source, value, title, summary };
    return { candidate, searchText: `${title} ${summary} ${preset.displayName} ${source.displayName}`.toLocaleLowerCase() };
  }));
});
const candidates = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return searchableCandidates.value.filter(({ searchText }) => searchText.includes(query)).map(({ candidate }) => candidate);
});
const { visible, remaining, size, more } = usePaged(candidates, [search, () => props.field], 20);
const adds = computed(() => ['protagonist.techniques', 'protagonist.fortunes', 'companions'].includes(props.field));
const limitation = computed(() => props.mode === 'simple' ? '' : props.field === 'protagonist.spiritRoot' ? ccText('This mode requires random spirit root rolls. Selected spirit root presets do not apply.') : props.field === 'protagonist.fortunes' ? ccText('This mode uses the original fortune rolls. Added fortunes do not apply.') : props.field.startsWith('companion') || props.step === 2 ? ccText('This mode does not allow companions. Selected companion content does not apply.') : '');
</script>

<template>
  <section
    class="cc-picker"
    :aria-label="ccText('Field preset directory')"
  >
    <p
      v-if="step === 2 && field !== 'companions'"
      class="cc-target"
    >
      <CcIcon name="edit" />
      <template v-if="targetName">
        {{ ccText('Apply to:') }}<strong>{{ targetName }}</strong>
      </template>
      <template v-else>
        {{ ccText('Select a companion from the list first.') }}
      </template>
    </p>
    <label class="cc-search">
      <CcIcon name="search" />
      <input
        v-model="search"
        type="search"
        :aria-label="ccText('Search {label}', { label: atomicLabels[field] ?? ccText('Presets') })"
        :placeholder="ccText('Search {label} or sources…', { label: atomicLabels[field] ?? ccText('Presets') })"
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
    <EmptyState
      v-if="state.directory && !candidates.length"
      :icon="search ? 'search' : 'library'"
      :text="search ? ccText('No matching options. Try another search.') : ccText('The directory has no presets of this type yet. Enter the values manually.')"
    />
    <article
      v-for="candidate in visible"
      :key="candidate.key"
      class="cc-candidate"
      :aria-label="candidate.title"
    >
      <header class="cc-candidate__header">
        <div class="cc-candidate__title">
          <h2>{{ candidate.title }}</h2>
          <p class="cc-meta cc-candidate__origin">
            <span class="cc-meta__label">{{ ccText('From') }}</span>
            <span class="cc-meta__value">{{ candidate.preset.displayName }}</span>
          </p>
        </div>
        <button
          type="button"
          class="cc-button cc-button--primary"
          :disabled="disabled"
          :aria-label="ccText(adds ? 'Add {title}, from {source}’s {preset}' : 'Use {title}, from {source}’s {preset}', { title: candidate.title, source: candidate.source.displayName, preset: candidate.preset.displayName })"
          @click="emit('select', field, candidate.value)"
        >
          <CcIcon
            v-if="adds"
            name="plus"
          />{{ adds ? ccText('Add') : ccText('Use') }}
        </button>
      </header>
      <div class="cc-candidate__source">
        <p class="cc-meta">
          <span class="cc-meta__label">{{ ccText('Source') }}</span>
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
    <ShowMore
      v-if="remaining > 0"
      :shown="visible.length"
      :total="candidates.length"
      :step="size"
      @more="more"
    />
    <div class="cc-gallery__footer">
      <span>{{ ccText('Total:') }} {{ candidates.length }} {{ ccText('items') }}</span>
      <button
        type="button"
        class="cc-text-button"
        :disabled="state.status === 'loading'"
        @click="emit('refresh')"
      >
        <CcIcon name="refresh" />{{ ccText('Refresh') }}
      </button>
    </div>
  </section>
</template>
