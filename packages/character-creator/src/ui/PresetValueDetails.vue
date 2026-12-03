<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref, useId } from 'vue';
import CcIcon from './CcIcon.vue';
import { describePresetValue } from './fields';
const props = withDefaults(defineProps<{
  value: unknown;
  omit?: readonly string[];
  label?: string;
  collapseLongText?: boolean;
}>(), { omit: () => [], label: '', collapseLongText: false });
const fields = computed(() => describePresetValue(props.value, props.label || ccText('Content'))
  .filter((field) => !props.omit.includes(field.key)));
/** Long text shows three lines; the reveal under it opens the rest in place, so the control never moves above the
    text it opens. */
const open = ref(new Set<string>());
const id = useId();
function toggle(key: string) { const next = new Set(open.value); if (!next.delete(key)) next.add(key); open.value = next; }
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
        <div
          v-if="collapseLongText && field.text.length > 120"
          role="group"
          :aria-label="`${field.label}${ccText(' details')}`"
        >
          <p
            :id="`${id}-${field.key}`"
            class="cc-prose"
            :class="{ 'cc-clamp': !open.has(field.key) }"
          >
            {{ field.text }}
          </p>
          <button
            type="button"
            class="cc-button cc-button--outline cc-button--sm cc-value-toggle"
            :aria-expanded="open.has(field.key)"
            :aria-controls="`${id}-${field.key}`"
            @click="toggle(field.key)"
          >
            {{ open.has(field.key) ? ccText('Collapse full text') : ccText('Expand full text') }}<CcIcon
              class="cc-chevron"
              name="chevron"
            />
          </button>
        </div>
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
