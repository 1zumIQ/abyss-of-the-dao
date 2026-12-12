<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref, watch } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import { OPENING_MODE_RULES } from '@daoyuan/rules/opening';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { drawOpeningSpiritRoot } from '../random';
import CcIcon from './CcIcon.vue';
import RollMeter from './RollMeter.vue';

/** The spirit root roll inside its sheet cell: result, earlier results this session, rolls used and Reroll. */
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean; labelledby: string }>();
const emit = defineEmits<{ change: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const limit = computed(() => OPENING_MODE_RULES[props.draft.mode].spiritRootRolls);
const used = computed(() => props.draft.random.spiritRootRolls);
const result = computed(() => props.draft.random.spiritRootResult);
// Earlier results are not part of the draft; they are kept only while the creator is open.
const earlier = ref<string[]>([]);
watch(() => [result.value, used.value] as const, ([next, count], [previous, previousCount]) => {
  if (count < previousCount || !count) earlier.value = [];
  else if (count > previousCount && previous && previous !== next) earlier.value = [previous, ...earlier.value].slice(0, 2);
});
function roll() {
  try { emit('change', drawOpeningSpiritRoot(props.draft, props.version), true); }
  catch (error) { emit('error', error); }
}
</script>

<template>
  <section
    class="cc-root-roll"
    :aria-labelledby="labelledby"
  >
    <p class="cc-root-roll__main">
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
        :used="used"
        :limit="limit"
      />
      <button
        type="button"
        class="cc-button cc-root-roll__button"
        :class="used ? 'cc-button--outline' : 'cc-button--primary'"
        :aria-label="used ? ccText('Reroll spirit root') : undefined"
        :disabled="disabled || used >= limit"
        @click="roll"
      >
        <CcIcon name="dice" />{{ used ? ccText('Reroll') : ccText('Roll spirit root') }}
      </button>
    </div>
  </section>
</template>
