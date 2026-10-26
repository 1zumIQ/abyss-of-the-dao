<script setup lang="ts">
import { ccText } from '../i18n';
import { computed } from 'vue';
import { describePresetValue } from './fields';
const props = withDefaults(defineProps<{
  value: unknown;
  omit?: readonly string[];
  label?: string;
  collapseLongText?: boolean;
}>(), { omit: () => [], label: '', collapseLongText: false });
const fields = computed(() => describePresetValue(props.value, props.label || ccText('Content'))
  .filter((field) => !props.omit.includes(field.key)));
</script>

<template>
  <dl
    v-if="fields.length"
    class="cc-value-fields"
  >
    <div
      v-for="field in fields"
      :key="field.key"
      class="cc-value-field"
      :class="{ 'cc-value-field--wide': field.multiline }"
    >
      <dt>{{ field.label }}</dt>
      <dd>
        <details
          v-if="collapseLongText && field.text.length > 120"
          class="cc-value-disclosure"
          :aria-label="`${field.label}${ccText(' details')}`"
        >
          <summary>
            <span class="cc-value-disclosure__preview">{{ field.text.slice(0, 88).trimEnd() }}…</span>
            <span class="cc-value-disclosure__expand">{{ ccText('Expand full text') }}</span>
            <span class="cc-value-disclosure__collapse">{{ ccText('Collapse full text') }}</span>
          </summary>
          <p class="cc-prose">
            {{ field.text }}
          </p>
        </details>
        <p
          v-else
          class="cc-prose"
        >
          {{ field.text }}
        </p>
      </dd>
    </div>
  </dl>
</template>
