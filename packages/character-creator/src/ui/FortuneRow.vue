<script setup lang="ts">
import { ccText } from '../i18n';
import { useId } from 'vue';
import type { OpeningFortuneCandidate } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';

/** One fortune in the candidate list. The row opens to its full text; the circle picks it. The circle is the
    list's only selection control and looks the same whether the row is open or not. */
const props = defineProps<{ candidate: OpeningFortuneCandidate; kind: string; selected: boolean; open: boolean; disabled: boolean }>();
const emit = defineEmits<{ toggle: []; pick: [] }>();
const id = useId();
const name = () => props.candidate.fortune.name;
</script>

<template>
  <li
    class="cc-fortune"
    :class="{ 'cc-fortune--selected': selected, 'cc-fortune--open': open, 'cc-fortune--true': candidate.isTrue }"
  >
    <button
      type="button"
      class="cc-fortune__main"
      :aria-expanded="open"
      :aria-controls="`${id}-text`"
      :aria-labelledby="`${id}-name`"
      :aria-describedby="kind ? `${id}-kind ${id}-text` : `${id}-text`"
      @click="emit('toggle')"
    >
      <span class="cc-fortune__name"><span :id="`${id}-name`">{{ candidate.fortune.name }}</span><span
        v-if="kind"
        :id="`${id}-kind`"
        class="cc-fortune__kind"
      >{{ kind }}</span></span>
      <span
        :id="`${id}-text`"
        class="cc-fortune__text"
      >{{ candidate.fortune.description }}</span>
      <CcIcon
        class="cc-chevron"
        name="chevron"
      />
    </button>
    <button
      type="button"
      class="cc-fortune__pick"
      :aria-pressed="selected"
      :aria-label="ccText('Select {name}', { name: name() })"
      :title="selected ? ccText('Deselect {name}', { name: name() }) : ccText('Select {name}', { name: name() })"
      :disabled="disabled"
      @click="emit('pick')"
    >
      <span
        class="cc-fortune__mark"
        aria-hidden="true"
      ><CcIcon
        v-if="selected"
        name="check"
      /></span>
    </button>
  </li>
</template>
