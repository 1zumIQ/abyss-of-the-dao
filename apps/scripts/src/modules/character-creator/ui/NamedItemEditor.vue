<script setup lang="ts">
import { ccText, CreatorError } from '../i18n';
import { ref, watch } from 'vue';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  companionSchema, fortuneSchema, techniqueSchema, type Companion, type Fortune, type Technique,
} from '@daoyuan/catalog/opening/contracts';
import PresetField from './PresetField.vue';
import { companionFields } from './fields';
type Item = Companion | Technique | Fortune;
const props = defineProps<{ kind: 'technique' | 'fortune' | 'companion'; item?: Item; disabled?: boolean }>();
const emit = defineEmits<{ save: [item: Item]; cancel: []; field: [field: string, apply: (value: unknown) => void] }>();
const fields = ref<Record<string, string>>({});
const error = ref('');
watch(() => [props.item, props.kind] as const, () => {
  fields.value = Object.fromEntries(Object.entries(props.item ?? {}).map(([key, value]) => [key, String(value)])); error.value = '';
}, { immediate: true });
function selectField(field: string) {
  emit('field', field, (value) => {
    if (typeof value !== 'string') throw new CreatorError('This preset cannot fill a text field.');
    fields.value[field] = value;
  });
}
function submit() {
  const schema = props.kind === 'companion' ? companionSchema : props.kind === 'technique' ? techniqueSchema : fortuneSchema;
  const input: Record<string, unknown> = { ...fields.value, name: fields.value.name ?? '' };
  if (props.kind !== 'companion') input.description ??= '';
  if (props.kind === 'technique') {
    if (fields.value.proficiency?.trim()) input.proficiency = Number(fields.value.proficiency); else delete input.proficiency;
  }
  const result = schema.safeParse(input);
  if (!result.success) { error.value = !fields.value.name?.trim() ? ccText('Enter a name first.') : ccText('Check field lengths. Proficiency must be between 0 and 100.'); return; }
  emit('save', result.data);
}
</script>

<template>
  <form
    class="cc-item-editor"
    @submit.prevent="submit"
  >
    <div
      v-if="kind === 'companion'"
      class="cc-form-grid"
    >
      <PresetField
        v-for="field in companionFields"
        :key="field.key"
        v-slot="{ id }"
        :label="field.label"
        :required="field.key === 'name'"
        :disabled="disabled"
        :class="{ 'cc-field--full': 'multiline' in field }"
        @preset="selectField(field.key)"
      >
        <textarea
          v-if="'multiline' in field"
          :id="id"
          v-model="fields[field.key]"
          :maxlength="field.max"
          rows="3"
          :disabled="disabled"
        />
        <input
          v-else
          :id="id"
          v-model="fields[field.key]"
          :maxlength="field.max"
          :disabled="disabled"
        >
      </PresetField>
    </div>
    <div
      v-else
      class="cc-form-grid"
    >
      <label class="cc-field cc-field--full">
        <span>{{ kind === 'technique' ? ccText('Technique name') : ccText('Fortune name') }}<span class="cc-required">{{ ccText('Required') }}</span>
        </span>
        <input
          v-model="fields.name"
          :maxlength="OPENING_NAME_MAX_LENGTH"
          :disabled="disabled"
        >
      </label>
      <label class="cc-field cc-field--full">
        <span>{{ kind === 'technique' ? ccText('Technique description') : ccText('Fortune effect') }}</span>
        <textarea
          v-model="fields.description"
          :maxlength="OPENING_PARAGRAPH_MAX_LENGTH"
          rows="4"
          :disabled="disabled"
        />
      </label>
      <template v-if="kind === 'technique'">
        <label class="cc-field">
          <span>{{ ccText('Type') }}</span>
          <input
            v-model="fields.type"
            :maxlength="OPENING_LINE_MAX_LENGTH"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span>{{ ccText('Technique realm') }}</span>
          <input
            v-model="fields.realm"
            :maxlength="OPENING_LINE_MAX_LENGTH"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span>{{ ccText('Proficiency (%)') }}</span>
          <input
            :value="fields.proficiency"
            type="number"
            min="0"
            max="100"
            step="any"
            :disabled="disabled"
            @input="fields.proficiency = ($event.target as HTMLInputElement).value"
          >
        </label>
      </template>
    </div>
    <p
      v-if="error"
      class="cc-error"
      role="alert"
    >
      {{ error }}
    </p>
    <div class="cc-editor-actions">
      <button
        type="submit"
        class="cc-button cc-button--primary"
        :disabled="disabled"
      >
        {{ item ? ccText('Save changes') : ccText('Add') }}
      </button>
      <button
        type="button"
        class="cc-button cc-button--quiet"
        @click="emit('cancel')"
      >
        {{ ccText('Cancel') }}
      </button>
    </div>
  </form>
</template>
