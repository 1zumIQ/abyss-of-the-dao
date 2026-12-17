<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import { drawOpeningFortunes, getOpeningSelectableFortunes, selectOpeningFortune, setOpeningRandomOptions } from '../random';
import { openingModeRules } from '@daoyuan/rules/opening';
import { type OpeningDraft, type OpeningFortuneCandidate, type OpeningRandomState } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';
import EmptyState from './EmptyState.vue';
import FortuneRow from './FortuneRow.vue';
import PresetButton from './PresetButton.vue';
import RollMeter from './RollMeter.vue';
import ShowMore from './ShowMore.vue';
import { usePaged } from './paged';

/** The fortune board. What is chosen sits at the top with its full text, apart from the list, so it never has to
    be found again among hundreds of fortunes. Below it, this roll's candidates, or in free selection the whole
    original pool, searchable, filterable by kind and shown a page at a time. */
type Filter = 'all' | 'normal' | 'ero' | 'true' | 'chosen';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ change: [draft: OpeningDraft, rolled: boolean, picked?: { name: string; selected: boolean }]; preset: []; error: [error: unknown] }>();
const search = ref('');
const filter = ref<Filter>('all');
const openKey = ref<string | null>(null);
/** Free selection can hold many picks; the first few show in full and the rest behind Show all. */
const CHOSEN_PREVIEW = 4;
const chosenAll = ref(false);
const chosenShown = computed(() => chosenAll.value ? selected.value : selected.value.slice(0, CHOSEN_PREVIEW));
const rules = computed(() => openingModeRules(props.draft.mode, props.version));
const free = computed(() => props.draft.random.customSelection);
const pool = computed(() => free.value ? getOpeningSelectableFortunes(props.draft, props.version) : props.draft.random.candidates);
const selected = computed(() => props.draft.random.selected);
const keyOf = (candidate: OpeningFortuneCandidate) => `${candidate.kind}:${candidate.isTrue ? 'true' : ''}:${candidate.fortune.name}`;
const isSelected = (candidate: OpeningFortuneCandidate) => selected.value.some((item) => item.kind === candidate.kind && item.fortune.name === candidate.fortune.name);
const filters = computed(() => {
  if (!free.value) return [];
  const counts = { all: pool.value.length, normal: 0, ero: 0, true: 0, chosen: selected.value.length };
  for (const candidate of pool.value) {
    if (candidate.isTrue) counts.true += 1;
    else if (candidate.kind === 'ero') counts.ero += 1;
    else counts.normal += 1;
  }
  return ([
    { key: 'all', label: ccText('All'), count: counts.all },
    { key: 'normal', label: ccText('Standard'), count: counts.normal },
    { key: 'ero', label: ccText('Intimacy fortune'), count: counts.ero },
    { key: 'true', label: ccText('True fortune'), count: counts.true },
    { key: 'chosen', label: ccText('Chosen'), count: counts.chosen },
  ] as const).filter((item) => item.key === 'all' || item.key === 'chosen' || item.count > 0);
});
/** Each pool candidate's searched text, lowercased once per pool rather than per keystroke. */
const searchTexts = computed(() => new Map(pool.value.map((candidate) => (
  [candidate, `${candidate.fortune.name} ${candidate.fortune.description}`.toLocaleLowerCase()] as const
))));
const matches = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return pool.value.filter((candidate) => {
    if (filter.value === 'normal' && (candidate.kind !== 'normal' || candidate.isTrue)) return false;
    if (filter.value === 'ero' && candidate.kind !== 'ero') return false;
    if (filter.value === 'true' && !candidate.isTrue) return false;
    if (filter.value === 'chosen' && !isSelected(candidate)) return false;
    return !query || searchTexts.value.get(candidate)!.includes(query);
  });
});
const { visible, remaining, size, more } = usePaged(matches, [search, filter, free]);
const left = computed(() => rules.value.fortuneRolls === null ? null : rules.value.fortuneRolls - props.draft.random.fortuneRolls);
const rollsLeft = computed(() => left.value === null ? ccText('Unlimited') : ccText('{left} rolls left · not refunded', { left: left.value }));
const options = computed(() => [
  ...(rules.value.cheat ? [{ key: 'cheat' as const, label: ccText('Defy fate'), on: props.draft.random.cheat }] : []),
  { key: 'ero' as const, label: ccText('Intimacy fortune'), on: props.draft.random.ero },
  ...(props.draft.random.ero ? [{ key: 'heavy' as const, label: ccText('Extreme content expansion'), on: props.draft.random.heavy }] : []),
  ...(rules.value.customSelection ? [{ key: 'customSelection' as const, label: ccText('Free selection'), on: free.value }] : []),
]);
/** Rolled modes keep one fortune per kind, so the chosen area shows a slot for each kind in play. */
const slots = computed(() => free.value ? [] : (props.draft.random.ero ? (['normal', 'ero'] as const) : (['normal'] as const)).map((kind) => ({
  kind,
  label: kind === 'ero' ? ccText('Intimacy fortune') : ccText('Standard fortune'),
  item: selected.value.find((entry) => entry.kind === kind),
})));
const rule = computed(() => free.value ? ccText('Select as many as you like.') : props.draft.random.ero ? ccText('Select one standard fortune and one intimacy fortune. Click again to deselect.') : ccText('Select one current candidate. Click again to deselect.'));
function kindOf(candidate: OpeningFortuneCandidate) {
  return candidate.isTrue ? ccText('True fortune') : candidate.kind === 'ero' ? ccText('Intimacy fortune') : '';
}
function draw() {
  try { openKey.value = null; emit('change', drawOpeningFortunes(props.draft, props.version), true); }
  catch (error) { emit('error', error); }
}
function toggle(key: 'cheat' | 'ero' | 'heavy' | 'customSelection', on: boolean) {
  try { emit('change', setOpeningRandomOptions(props.draft, { [key]: !on } as Partial<OpeningRandomState>, props.version), false); }
  catch (error) { emit('error', error); }
}
function pick(candidate: OpeningFortuneCandidate) {
  try {
    const next = selectOpeningFortune(props.draft, candidate, props.version);
    const nowSelected = next.random.selected.some((item) => item.kind === candidate.kind && item.fortune.name === candidate.fortune.name);
    emit('change', next, false, { name: candidate.fortune.name, selected: nowSelected });
  } catch (error) { emit('error', error); }
}
</script>

<template>
  <section
    class="cc-panel cc-board"
    aria-labelledby="cc-fortune-heading"
  >
    <div class="cc-panel__head">
      <h2
        id="cc-fortune-heading"
        class="cc-panel__title"
      >
        {{ ccText('Fortunes') }}
      </h2>
      <span class="cc-panel__sub">{{ free ? ccText('Free choice') : ccText('Original rolls') }}</span>
      <span class="cc-spacer" />
      <RollMeter
        v-if="!free && rules.fortuneRolls !== null"
        :used="draft.random.fortuneRolls"
        :limit="rules.fortuneRolls"
      />
      <PresetButton
        :label="ccText('Fortune presets')"
        icon-only
        :disabled="disabled"
        @click="emit('preset')"
      />
    </div>
    <div
      class="cc-toggles cc-board__options"
      role="group"
      :aria-label="ccText('Fortune options')"
    >
      <button
        v-for="option in options"
        :key="option.key"
        type="button"
        class="cc-toggle"
        :aria-pressed="option.on"
        :disabled="disabled"
        @click="toggle(option.key, option.on)"
      >
        <span
          class="cc-toggle__mark"
          aria-hidden="true"
        ><CcIcon
          v-if="option.on"
          name="check"
        /></span>{{ option.label }}
      </button>
    </div>

    <section
      class="cc-chosen"
      aria-labelledby="cc-chosen-heading"
    >
      <div class="cc-section-head">
        <h3
          id="cc-chosen-heading"
          class="cc-section-head__title"
        >
          {{ ccText('Chosen fortunes') }}<span class="cc-panel__count">{{ selected.length }}</span>
        </h3>
        <span class="cc-section-head__rule">{{ rule }}</span>
      </div>
      <ul class="cc-chosen__list">
        <template v-if="!free">
          <li
            v-for="slot in slots"
            :key="slot.kind"
            class="cc-chosen__item"
            :class="{ 'cc-chosen__item--empty': !slot.item }"
          >
            <template v-if="slot.item">
              <span class="cc-chosen__name">{{ slot.item.fortune.name }}<span
                v-if="kindOf(slot.item)"
                class="cc-fortune__kind"
              >{{ kindOf(slot.item) }}</span></span>
              <p class="cc-chosen__text">
                {{ slot.item.fortune.description }}
              </p>
              <button
                type="button"
                class="cc-icon-button cc-icon-button--sm cc-chosen__remove"
                :aria-label="ccText('Remove {name}', { name: slot.item.fortune.name })"
                :title="ccText('Remove {name}', { name: slot.item.fortune.name })"
                :disabled="disabled"
                @click="pick(slot.item)"
              >
                <CcIcon name="close" />
              </button>
            </template>
            <template v-else>
              <span class="cc-chosen__slot">{{ slot.label }}</span>
              <p class="cc-chosen__text">
                {{ pool.length ? ccText('Not chosen yet. Pick one from the candidates below.') : ccText('Roll first, then pick one from the candidates.') }}
              </p>
            </template>
          </li>
        </template>
        <template v-else>
          <li
            v-for="item in chosenShown"
            :key="keyOf(item)"
            class="cc-chosen__item"
          >
            <span class="cc-chosen__name">{{ item.fortune.name }}<span
              v-if="kindOf(item)"
              class="cc-fortune__kind"
            >{{ kindOf(item) }}</span></span>
            <p class="cc-chosen__text">
              {{ item.fortune.description }}
            </p>
            <button
              type="button"
              class="cc-icon-button cc-icon-button--sm cc-chosen__remove"
              :aria-label="ccText('Remove {name}', { name: item.fortune.name })"
              :title="ccText('Remove {name}', { name: item.fortune.name })"
              :disabled="disabled"
              @click="pick(item)"
            >
              <CcIcon name="close" />
            </button>
          </li>
          <li
            v-if="selected.length > CHOSEN_PREVIEW"
            class="cc-chosen__all"
          >
            <button
              type="button"
              class="cc-button cc-button--outline cc-button--sm"
              :aria-expanded="chosenAll"
              @click="chosenAll = !chosenAll"
            >
              {{ chosenAll ? ccText('Show fewer') : ccText('Show all {count} chosen', { count: selected.length }) }}<CcIcon
                class="cc-chevron"
                name="chevron"
              />
            </button>
          </li>
          <li
            v-if="!selected.length"
            class="cc-chosen__item cc-chosen__item--empty"
          >
            <p class="cc-chosen__text">
              {{ ccText('Nothing chosen yet. Pick as many as you like from the list below.') }}
            </p>
          </li>
        </template>
      </ul>
    </section>

    <EmptyState
      v-if="!free && !pool.length"
      icon="dice"
      :text="ccText('No fortunes drawn yet. Draw, then pick from the candidates. Used rolls are not refunded.')"
    >
      <button
        type="button"
        class="cc-button cc-button--primary cc-button--lg"
        aria-describedby="cc-fortune-roll-sub"
        :disabled="disabled || (left !== null && left <= 0)"
        @click="draw"
      >
        <CcIcon name="dice" />{{ ccText('Roll fortunes') }}
      </button>
      <span
        id="cc-fortune-roll-sub"
        class="cc-action-sub"
      >{{ rollsLeft }}</span>
    </EmptyState>

    <section
      v-else
      class="cc-browse"
      aria-labelledby="cc-browse-heading"
    >
      <div class="cc-section-head">
        <h3
          id="cc-browse-heading"
          class="cc-section-head__title"
        >
          {{ free ? ccText('Original fortunes') : ccText('Fortune candidates') }}<span class="cc-panel__count">{{ free ? matches.length : pool.length }}</span>
        </h3>
        <span class="cc-section-head__rule">{{ ccText('Open a fortune to read all of it.') }}</span>
      </div>
      <div
        v-if="free"
        class="cc-browse__tools"
      >
        <label class="cc-search">
          <CcIcon name="search" />
          <input
            v-model="search"
            type="search"
            :aria-label="ccText('Search original fortunes')"
            :placeholder="ccText('Search names and effects')"
          >
        </label>
        <div
          class="cc-chips"
          role="group"
          :aria-label="ccText('Fortune kind')"
        >
          <button
            v-for="item in filters"
            :key="item.key"
            type="button"
            class="cc-chip"
            :aria-pressed="filter === item.key"
            @click="filter = item.key"
          >
            {{ item.label }}<span class="cc-chip__count">{{ item.count }}</span>
          </button>
        </div>
      </div>
      <ul
        v-if="visible.length"
        class="cc-fortunes"
        role="list"
        :aria-label="free ? ccText('Original fortunes') : ccText('Fortune candidates')"
      >
        <FortuneRow
          v-for="candidate in visible"
          :key="keyOf(candidate)"
          :candidate="candidate"
          :kind="kindOf(candidate)"
          :selected="isSelected(candidate)"
          :open="openKey === keyOf(candidate)"
          :disabled="disabled"
          @toggle="openKey = openKey === keyOf(candidate) ? null : keyOf(candidate)"
          @pick="pick(candidate)"
        />
      </ul>
      <EmptyState
        v-else
        :icon="filter === 'chosen' ? 'check' : 'search'"
        :text="filter === 'chosen' ? ccText('Nothing chosen yet. Pick as many as you like from the list below.') : ccText('No matching original fortunes.')"
      />
      <ShowMore
        v-if="remaining > 0"
        :shown="visible.length"
        :total="matches.length"
        :step="size"
        @more="more"
      />
      <div
        v-if="!free"
        class="cc-board__roll"
      >
        <button
          type="button"
          class="cc-button cc-button--outline"
          aria-describedby="cc-fortune-reroll-sub"
          :disabled="disabled || (left !== null && left <= 0)"
          @click="draw"
        >
          <CcIcon name="dice" />{{ ccText('Reroll fortunes') }}
        </button>
        <span
          id="cc-fortune-reroll-sub"
          class="cc-action-sub"
        >{{ rollsLeft }}</span>
      </div>
    </section>
  </section>
</template>
