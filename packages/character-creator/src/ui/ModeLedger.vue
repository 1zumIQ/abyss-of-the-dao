<script setup lang="ts">
import { ccText } from '../i18n';
import { useId } from 'vue';
import { modeSchema, type Mode } from '@daoyuan/domain/opening/contracts';
import { openingModeRules } from '@daoyuan/rules/opening';
import CcIcon from './CcIcon.vue';
import { modeDescriptions, modeLabels } from './fields';

/** The three modes as rows of a comparison table; each row is the selector for its mode. */
const props = defineProps<{ mode: Mode; disabled: boolean; version?: string }>();
const emit = defineEmits<{ mode: [mode: Mode] }>();
const id = useId();
const modes = modeSchema.options.map((mode) => {
  const rules = openingModeRules(mode, props.version);
  return {
    mode,
    get label() { return modeLabels[mode]; },
    get root() { return rules.spiritRootRolls ? ccText('{count} rolls', { count: rules.spiritRootRolls }) : ccText('Choose'); },
    get fortune() { return rules.manualFortunes || rules.fortuneRolls === null ? ccText('Choose') : ccText('{count} rolls', { count: rules.fortuneRolls }); },
    get companions() { return rules.companions ? ccText('Allowed') : ccText('Unavailable'); },
    companionsAllowed: rules.companions,
  };
});
</script>

<template>
  <section
    class="cc-panel cc-ledger"
    role="group"
    :aria-label="ccText('Opening mode')"
  >
    <div class="cc-ledger__table">
      <div
        class="cc-ledger__keys"
        aria-hidden="true"
      >
        <span>{{ ccText('Mode') }}</span>
        <span>{{ ccText('Spirit root') }}</span>
        <span>{{ ccText('Fortunes') }}</span>
        <span>{{ ccText('Companions') }}</span>
      </div>
      <button
        v-for="item in modes"
        :key="item.mode"
        type="button"
        class="cc-ledger__mode"
        :aria-pressed="mode === item.mode"
        :aria-describedby="`${id}-${item.mode}`"
        :disabled="disabled"
        @click="mode !== item.mode && emit('mode', item.mode)"
      >
        <span class="cc-ledger__head"><span
          class="cc-radio"
          aria-hidden="true"
        ><span
          v-if="mode === item.mode"
          class="cc-radio__fill"
        /></span>{{ item.label }}</span>
        <span
          class="cc-ledger__value"
          aria-hidden="true"
        >{{ item.root }}</span>
        <span
          class="cc-ledger__value"
          aria-hidden="true"
        >{{ item.fortune }}</span>
        <span
          class="cc-ledger__value"
          :class="{ 'cc-ledger__value--off': !item.companionsAllowed }"
          aria-hidden="true"
        >{{ item.companions }}</span>
        <span
          :id="`${id}-${item.mode}`"
          class="cc-sr-only"
          aria-hidden="true"
        >{{ ccText('Spirit root') }} {{ item.root }} · {{ ccText('Fortunes') }} {{ item.fortune }} · {{ ccText('Companions') }} {{ item.companions }}</span>
      </button>
    </div>
    <p class="cc-ledger__note">
      <CcIcon name="info" />{{ openingModeRules(mode, version).mixedFortunes ? ccText('Start as a mortal with five spirit root rolls and five fortune rolls. No companions.') : modeDescriptions[mode] }}
    </p>
  </section>
</template>
