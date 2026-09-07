<script setup lang="ts">
import { ref, watch } from 'vue';
import { companionSchema, fortuneSchema, techniqueSchema, type Companion, type Fortune, type Technique } from '@daoyuan/catalog/opening/contracts';
import { companionFields } from './fields';
type Item = Companion | Technique | Fortune;
const props = defineProps<{ kind: 'technique' | 'fortune' | 'companion'; item?: Item; disabled?: boolean }>();
const emit = defineEmits<{ save: [item: Item]; cancel: []; field: [field: string] }>();
const fields = ref<Record<string, string>>({});
const error = ref('');
watch(() => [props.item, props.kind] as const, () => {
  fields.value = Object.fromEntries(Object.entries(props.item ?? {}).map(([key, value]) => [key, String(value)])); error.value = '';
}, { immediate: true });
function submit() {
  const schema = props.kind === 'companion' ? companionSchema : props.kind === 'technique' ? techniqueSchema : fortuneSchema;
  const input: Record<string, unknown> = { ...fields.value, name: fields.value.name ?? '' };
  if (props.kind !== 'companion') input.description ??= '';
  if (props.kind === 'technique') {
    if (fields.value.proficiency?.trim()) input.proficiency = Number(fields.value.proficiency); else delete input.proficiency;
  }
  const result = schema.safeParse(input);
  if (!result.success) { error.value = !fields.value.name?.trim() ? '请填写名称，再保存这项设定。' : '请检查字段长度；功法熟练度须为 0–100。'; return; }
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
      <label
        v-for="field in companionFields"
        :key="field.key"
        class="cc-field"
        :class="{ 'cc-field--full': 'multiline' in field }"
      >
        <span>{{ field.label }}<span
          v-if="field.key === 'name'"
          class="cc-required"
        >必填</span>
        </span>
        <textarea
          v-if="'multiline' in field"
          v-model="fields[field.key]"
          :maxlength="field.max"
          rows="3"
          :disabled="disabled"
          @focus="emit('field', field.key)"
        />
        <input
          v-else
          v-model="fields[field.key]"
          :maxlength="field.max"
          :disabled="disabled"
          @focus="emit('field', field.key)"
        >
      </label>
    </div>
    <div
      v-else
      class="cc-form-grid"
    >
      <label class="cc-field cc-field--full">
        <span>{{ kind === 'technique' ? '功法名称' : '气运名称' }}<span class="cc-required">必填</span>
        </span>
        <input
          v-model="fields.name"
          maxlength="128"
          :disabled="disabled"
        >
      </label>
      <label class="cc-field cc-field--full">
        <span>{{ kind === 'technique' ? '功法说明' : '气运效果' }}</span>
        <textarea
          v-model="fields.description"
          maxlength="8192"
          rows="4"
          :disabled="disabled"
        />
      </label>
      <template v-if="kind === 'technique'">
        <label class="cc-field">
          <span>类型</span>
          <input
            v-model="fields.type"
            maxlength="512"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span>功法境界</span>
          <input
            v-model="fields.realm"
            maxlength="512"
            :disabled="disabled"
          >
        </label>
        <label class="cc-field">
          <span>熟练度（%）</span>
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
        {{ item ? '保存修改' : '添加设定' }}
      </button>
      <button
        type="button"
        class="cc-button cc-button--quiet"
        @click="emit('cancel')"
      >
        取消编辑
      </button>
    </div>
  </form>
</template>
