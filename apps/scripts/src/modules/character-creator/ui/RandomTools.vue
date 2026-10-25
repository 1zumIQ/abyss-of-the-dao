<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import { drawOpeningFortunes, drawOpeningSpiritRoot, getOpeningSelectableFortunes, selectOpeningFortune, setOpeningRandomOptions } from '@daoyuan/card-data/opening';
import { OPENING_MODE_RULES } from '@daoyuan/rules/opening';
import { type OpeningDraft, type OpeningFortuneCandidate, type OpeningRandomState } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';
import FortuneOption from './FortuneOption.vue';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; kind: 'root' | 'fortune'; disabled: boolean }>();
const emit = defineEmits<{ change: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const search = ref('');
const showAll = ref(false);
const rules = computed(() => OPENING_MODE_RULES[props.draft.mode]);
const pool = computed(() => props.draft.random.customSelection ? getOpeningSelectableFortunes(props.draft, props.version) : props.draft.random.candidates);
const filtered = computed(() => pool.value.filter((candidate) => `${candidate.fortune.name} ${candidate.fortune.description}`.includes(search.value.trim())));
const candidates = computed(() => showAll.value ? filtered.value : filtered.value.slice(0, 15));
function draw() {
  try { emit('change', props.kind === 'root' ? drawOpeningSpiritRoot(props.draft, props.version) : drawOpeningFortunes(props.draft, props.version), true); }
  catch (error) { emit('error', error); }
}
function setOption(key: 'cheat' | 'ero' | 'heavy' | 'customSelection', event: Event) {
  try { emit('change', setOpeningRandomOptions(props.draft, { [key]: (event.target as HTMLInputElement).checked } as Partial<OpeningRandomState>), false); }
  catch (error) { emit('error', error); }
}
function selected(candidate: OpeningFortuneCandidate) { return props.draft.random.selected.some((item) => item.kind === candidate.kind && item.fortune.name === candidate.fortune.name); }
function select(candidate: OpeningFortuneCandidate) {
  try { emit('change', selectOpeningFortune(props.draft, candidate, props.version), false); }
  catch (error) { emit('error', error); }
}
</script>

<template>
  <section
    v-if="kind === 'root'"
    class="cc-random-root"
    :aria-label="ccText('Original spirit root rolls')"
  >
    <div>
      <span class="cc-muted">{{ ccText('Current spirit root') }}</span>
      <strong>{{ draft.random.spiritRootResult || ccText('Not rolled yet') }}</strong>
      <p class="cc-muted">
        {{ ccText('Rolled') }} {{ draft.random.spiritRootRolls }} / {{ rules.spiritRootRolls }} {{ ccText('times') }}
      </p>
    </div>
    <button
      type="button"
      class="cc-button cc-button--primary"
      :disabled="disabled || draft.random.spiritRootRolls >= rules.spiritRootRolls"
      @click="draw"
    >
      {{ draft.random.spiritRootRolls ? ccText('Reroll spirit root') : ccText('Roll spirit root') }}
    </button>
  </section>
  <section
    v-else
    class="cc-random"
    aria-labelledby="cc-random-heading"
  >
    <div class="cc-section-heading">
      <div>
        <h2 id="cc-random-heading">
          {{ ccText('Original fortune rolls') }}
        </h2>
      </div>
      <span class="cc-muted">{{ rules.fortuneRolls === null ? `${ccText('Rolled ')}${draft.random.fortuneRolls}${ccText(' times · unlimited')}` : `${ccText('Rolled ')}${draft.random.fortuneRolls} / ${rules.fortuneRolls}${ccText(' times')}` }}</span>
    </div>
    <p class="cc-muted">
      {{ draft.random.customSelection ? ccText('Select as many as you like.') : draft.random.ero ? ccText('Select one standard fortune and one intimacy fortune. Click again to deselect.') : ccText('Select one current candidate. Click again to deselect.') }}
    </p>
    <div class="cc-inline-options">
      <label v-if="rules.cheat">
        <input
          type="checkbox"
          :checked="draft.random.cheat"
          :disabled="disabled"
          @change="setOption('cheat', $event)"
        >{{ ccText('Defy fate') }}</label>
      <label>
        <input
          type="checkbox"
          :checked="draft.random.ero"
          :disabled="disabled"
          @change="setOption('ero', $event)"
        >{{ ccText('Intimacy fortune') }}</label>
      <label v-if="draft.random.ero">
        <input
          type="checkbox"
          :checked="draft.random.heavy"
          :disabled="disabled"
          @change="setOption('heavy', $event)"
        >{{ ccText('Extreme content expansion') }}</label>
      <label v-if="rules.customSelection">
        <input
          type="checkbox"
          :checked="draft.random.customSelection"
          :disabled="disabled"
          @change="setOption('customSelection', $event)"
        >{{ ccText('Free selection') }}</label>
    </div>
    <button
      v-if="!draft.random.customSelection"
      type="button"
      class="cc-button cc-button--primary"
      :disabled="disabled || (rules.fortuneRolls !== null && draft.random.fortuneRolls >= rules.fortuneRolls)"
      @click="draw"
    >
      {{ draft.random.fortuneRolls ? ccText('Reroll fortunes') : ccText('Roll fortunes') }}
    </button>
    <label
      v-if="draft.random.customSelection"
      class="cc-search"
    >
      <CcIcon name="search" />
      <input
        v-model="search"
        type="search"
        :aria-label="ccText('Search original fortunes')"
        :placeholder="ccText('Search original fortunes')"
      >
    </label>
    <div class="cc-fortune-grid">
      <FortuneOption
        v-for="candidate in candidates"
        :key="`${candidate.kind}:${candidate.fortune.name}`"
        :candidate="candidate"
        :selected="selected(candidate)"
        :disabled="disabled"
        @select="select(candidate)"
      />
    </div>
    <p
      v-if="draft.random.customSelection && !filtered.length"
      class="cc-muted"
    >
      {{ ccText('No matching original fortunes.') }}
    </p>
    <div
      v-if="filtered.length > 15 && !showAll"
      class="cc-item-actions"
    >
      <span class="cc-muted">{{ ccText('Total:') }} {{ filtered.length }} {{ ccText('fortunes') }}</span>
      <button
        type="button"
        class="cc-text-button"
        @click="showAll = true"
      >
        {{ ccText('Show all') }}
      </button>
    </div>
  </section>
</template>
