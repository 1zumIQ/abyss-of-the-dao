<script setup lang="ts">
import { textLimit } from './text-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { ccText, CreatorError } from '../i18n';
import { ref, watch } from 'vue';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  OPENING_PROFICIENCY_MAX,
  OPENING_PROFICIENCY_MIN,
  companionSchema, fortuneSchema, techniqueSchema, type Companion, type Fortune, type Technique,
} from '@daoyuan/domain/opening/contracts';
import PresetField from './PresetField.vue';
import { vAutosize } from './autosize';
import { companionFields } from './fields';
type Item = Companion | Technique | Fortune;
/** The fields of one technique, fortune or companion. The surrounding dialog owns the submit button. */
const props = defineProps<{ kind: 'technique' | 'fortune' | 'companion'; item?: Item; disabled?: boolean; formId: string }>();
const emit = defineEmits<{ save: [item: Item]; field: [field: string, apply: (value: unknown) => void] }>();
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
    :id="formId"
    class="cc-item-editor"
    novalidate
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
        :class="{ 'cc-field--full': field.multiline || field.key === 'name' }"
        @preset="selectField(field.key)"
      >
        <textarea
          v-if="field.multiline"
          :id="id"
          v-model="fields[field.key]"
          v-autosize
          class="cc-textarea"
          v-bind="textLimit(field.max)"
          rows="3"
          :disabled="disabled"
        />
        <input
          v-else
          :id="id"
          v-model="fields[field.key]"
          v-bind="textLimit(field.max)"
          :disabled="disabled"
        >
      </PresetField>
    </div>
    <div
      v-else
      class="cc-form-grid cc-form-grid--item"
    >
      <label class="cc-field cc-field--full">
        <span class="cc-field__heading">{{ kind === 'technique' ? ccText('Technique name') : ccText('Fortune name') }}<span class="cc-required">{{ ccText('Required') }}</span></span>
        <input
          v-model="fields.name"
          v-bind="textLimit(OPENING_NAME_MAX_LENGTH)"
          :disabled="disabled"
        >
      </label>
      <template v-if="kind === 'technique'">
        <label class="cc-field">
          <span class="cc-field__heading">{{ ccText('Type') }}</span>
          <input
            v-model="fields.type"
            v-bind="textLimit(OPENING_LINE_MAX_LENGTH)"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span class="cc-field__heading">{{ ccText('Technique realm') }}</span>
          <input
            v-model="fields.realm"
            v-bind="textLimit(OPENING_LINE_MAX_LENGTH)"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span class="cc-field__heading">{{ ccText('Proficiency (%)') }}</span>
          <input
            :value="fields.proficiency"
            type="number"
            :min="OPENING_PROFICIENCY_MIN"
            :max="OPENING_PROFICIENCY_MAX"
            step="any"
            :disabled="disabled"
            @input="fields.proficiency = ($event.target as HTMLInputElement).value"
          >
        </label>
      </template>
      <div class="cc-field cc-field--full">
        <span class="cc-field__heading"><label :for="`${formId}-description`">{{ kind === 'technique' ? ccText('Technique description') : ccText('Fortune effect') }}</label><span class="cc-field__count">{{ codePointLength(fields.description ?? '') }} / {{ OPENING_PARAGRAPH_MAX_LENGTH }}</span></span>
        <textarea
          :id="`${formId}-description`"
          v-model="fields.description"
          v-autosize
          class="cc-textarea cc-textarea--tall"
          v-bind="textLimit(OPENING_PARAGRAPH_MAX_LENGTH)"
          rows="6"
          :disabled="disabled"
        />
      </div>
    </div>
    <p
      v-if="error"
      class="cc-error"
      role="alert"
    >
      {{ error }}
    </p>
  </form>
</template>
