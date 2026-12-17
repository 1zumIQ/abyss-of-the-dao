<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref, watch } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import { openingModeRules } from '@daoyuan/rules/opening';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { openingFortunes } from '../opening-fortunes';
import { drawOpeningRoots } from '../random';
import CcIcon from './CcIcon.vue';
import RollMeter from './RollMeter.vue';

/** The spirit root roll inside its sheet cell: result, earlier results this session, rolls used and Reroll. */
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean; labelledby: string }>();
const emit = defineEmits<{ change: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const limit = computed(() => openingModeRules(props.draft.mode, props.version).spiritRootRolls);
const used = computed(() => props.draft.random.spiritRootRolls);
const simple = computed(() => props.draft.mode === 'simple');
const result = computed(() => simple.value ? props.draft.protagonist.spiritRoot : props.draft.random.spiritRootResult);
const bonus = computed(() => openingFortunes(props.draft, props.version).find((item) => item.remaining === 1));
const batch = ref<string[]>([]);
const batchRoll = ref(0);
const hasBatch = computed(() => batch.value.length > 1 && batchRoll.value === used.value && batch.value.includes(result.value ?? ''));
// Earlier results are not part of the draft; they are kept only while the creator is open.
const earlier = ref<string[]>([]);
watch(() => [result.value, used.value] as const, ([next, count], [previous, previousCount]) => {
  if (count < previousCount || !count) earlier.value = [];
  else if (count > previousCount && previous && previous !== next) earlier.value = [previous, ...earlier.value].slice(0, 2);
});
function roll(count: 1 | 10 | 100) {
  try {
    const { next, results } = drawOpeningRoots(props.draft, props.version, count);
    batch.value = results;
    batchRoll.value = next.random.spiritRootRolls;
    emit('change', next, true);
  } catch (error) { emit('error', error); }
}
function choose(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  if (!hasBatch.value || !batch.value.includes(value)) return;
  const next = structuredClone(props.draft);
  if (simple.value) next.protagonist.spiritRoot = value;
  else next.random.spiritRootResult = value;
  emit('change', next, false);
}
</script>

<template>
  <section
    class="cc-root-roll"
    :aria-labelledby="labelledby"
  >
    <p
      v-if="!simple"
      class="cc-root-roll__main"
    >
      <span
        class="cc-root-roll__value"
        :class="{ 'cc-root-roll__value--empty': !result }"
      >{{ result || ccText('Not rolled yet') }}</span>
      <span
        v-if="earlier.length"
        class="cc-root-roll__earlier"
        :aria-label="ccText('Earlier results: {results}', { results: earlier.join('、') })"
      ><s
        v-for="(item, index) in earlier"
        :key="index"
        aria-hidden="true"
      >{{ item }}</s></span>
    </p>
    <div class="cc-root-roll__actions">
      <RollMeter
        v-if="!simple"
        :used="used"
        :limit="limit"
      />
      <button
        type="button"
        class="cc-button cc-root-roll__button"
        :class="used ? 'cc-button--outline' : 'cc-button--primary'"
        :aria-label="used ? ccText('Reroll spirit root') : undefined"
        :disabled="disabled || (!simple && used >= limit)"
        @click="roll(1)"
      >
        <CcIcon name="dice" />{{ used ? ccText('Reroll') : ccText('Roll spirit root') }}
      </button>
      <button
        v-if="version === '5.7.0' && draft.mode !== 'hard'"
        type="button"
        class="cc-button cc-button--outline"
        :disabled="disabled || (!simple && (draft.random.spiritRootTenUsed || used + 10 > limit))"
        @click="roll(10)"
      >
        {{ ccText('Roll 10') }}
      </button>
      <button
        v-if="simple"
        type="button"
        class="cc-button cc-button--outline"
        :disabled="disabled"
        @click="roll(100)"
      >
        {{ ccText('Roll 100') }}
      </button>
    </div>
    <select
      v-if="hasBatch"
      :aria-label="ccText('Choose a spirit root from this roll')"
      :value="result"
      :disabled="disabled"
      @change="choose"
    >
      <option
        v-for="(item, index) in batch"
        :key="index"
        :value="item"
      >
        {{ item }}
      </option>
    </select>
    <details
      v-if="bonus"
      class="cc-root-roll__bonus"
    >
      <summary>{{ bonus.name }}</summary>
      {{ bonus.description }}
    </details>
  </section>
</template>
