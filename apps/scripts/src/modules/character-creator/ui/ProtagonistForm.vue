<script setup lang="ts">
import type { Mode } from '@daoyuan/catalog/opening/contracts';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import { OPENING_NORMAL_REALMS, type OpeningDraft } from '@daoyuan/catalog/opening/rules';
import RandomTools from './RandomTools.vue';
import { modeDescriptions, modeLabels } from './fields';
defineProps<{ draft: OpeningDraft; version: '5.2.0' | '5.3.0'; disabled: boolean }>();
const emit = defineEmits<{ mode: [mode: Mode]; field: [field: AtomicField]; input: [field: 'name' | 'gender' | 'race' | 'identity' | 'realm' | 'spiritRoot' | 'appearance', value: string]; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const fields = [ {key:'name',label:'姓名',max:128}, {key:'gender',label:'性别',max:512}, {key:'race',label:'种族',max:512}, {key:'identity',label:'身份',max:8192} ] as const;
</script>

<template>
  <div class="cc-mode">
    <span>模式</span>
    <div
      class="cc-segmented"
      role="group"
      aria-label="开局模式"
    >
      <button
        v-for="(label, mode) in modeLabels"
        :key="mode"
        type="button"
        :aria-pressed="draft.mode === mode"
        :disabled="disabled"
        @click="emit('mode', mode)"
      >
        {{ label }}
      </button>
    </div>
  </div>
  <p class="cc-mode-description">
    {{ modeDescriptions[draft.mode] }}
  </p>
  <div class="cc-form-grid cc-protagonist-form">
    <label
      v-for="field in fields"
      :key="field.key"
      class="cc-field"
    >
      <span>{{ field.label }}<span
        v-if="field.key === 'name'"
        class="cc-required"
        aria-hidden="true"
      >*</span>
      </span>
      <input
        :id="`cc-${field.key}`"
        :value="draft.protagonist[field.key]"
        :maxlength="field.max"
        :required="field.key === 'name'"
        :disabled="disabled"
        :list="field.key === 'gender' ? 'cc-genders' : undefined"
        @focus="emit('field', `protagonist.${field.key}`)"
        @input="emit('input', field.key, ($event.target as HTMLInputElement).value)"
      >
    </label>
    <label class="cc-field">
      <span>境界</span>
      <select
        v-if="draft.mode === 'normal'"
        id="cc-realm"
        :value="draft.protagonist.realm"
        :disabled="disabled"
        @focus="emit('field', 'protagonist.realm')"
        @change="emit('input', 'realm', ($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="realm in OPENING_NORMAL_REALMS"
          :key="realm"
        >{{ realm }}</option>
      </select>
      <input
        v-else
        id="cc-realm"
        :value="draft.protagonist.realm"
        maxlength="512"
        :disabled="disabled || draft.mode === 'hard'"
        @focus="emit('field', 'protagonist.realm')"
        @input="emit('input', 'realm', ($event.target as HTMLInputElement).value)"
      >
    </label>
    <label
      v-if="draft.mode === 'simple'"
      class="cc-field"
    >
      <span>灵根</span>
      <input
        id="cc-spiritRoot"
        :value="draft.protagonist.spiritRoot"
        maxlength="8192"
        :disabled="disabled"
        @focus="emit('field', 'protagonist.spiritRoot')"
        @input="emit('input', 'spiritRoot', ($event.target as HTMLInputElement).value)"
      >
    </label>
    <div
      v-else
      class="cc-field cc-field--full"
    >
      <RandomTools
        :draft="draft"
        :version="version"
        kind="root"
        :disabled="disabled"
        @change="(next, rolled) => emit('random', next, rolled)"
        @error="emit('error', $event)"
      />
    </div>
    <label class="cc-field cc-field--full">
      <span>容貌描述</span>
      <textarea
        id="cc-appearance"
        :value="draft.protagonist.appearance"
        maxlength="8192"
        rows="6"
        :disabled="disabled"
        @focus="emit('field', 'protagonist.appearance')"
        @input="emit('input', 'appearance', ($event.target as HTMLTextAreaElement).value)"
      />
      <small>{{ draft.protagonist.appearance.length }} / 8192</small>
    </label>
  </div>
  <datalist id="cc-genders">
    <option value="女" />
    <option value="男" />
  </datalist>
</template>
