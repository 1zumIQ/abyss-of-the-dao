<script setup lang="ts">
import { computed } from 'vue';
import { describePresetValue } from './fields';
const props = withDefaults(defineProps<{
  value: unknown;
  omit?: readonly string[];
  label?: string;
  collapseLongText?: boolean;
}>(), { omit: () => [], label: '内容', collapseLongText: false });
const fields = computed(() => describePresetValue(props.value, props.label)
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
          :aria-label="`${field.label}详情`"
        >
          <summary>
            <span class="cc-value-disclosure__preview">{{ field.text.slice(0, 88).trimEnd() }}…</span>
            <span class="cc-value-disclosure__expand">展开全文</span>
            <span class="cc-value-disclosure__collapse">收起全文</span>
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
