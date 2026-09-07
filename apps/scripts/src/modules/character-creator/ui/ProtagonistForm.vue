<script setup lang="ts">
import type { Mode } from '@daoyuan/catalog/opening/contracts';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import { OPENING_NORMAL_REALMS, type OpeningDraft } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import HelpHint from './HelpHint.vue';
import RandomTools from './RandomTools.vue';
import PresetField from './PresetField.vue';
import { modeDescriptions, modeLabels } from './fields';
defineProps<{ draft: OpeningDraft; version: '5.2.0' | '5.3.0'; disabled: boolean }>();
const emit = defineEmits<{ mode: [mode: Mode]; field: [field: AtomicField]; input: [field: 'name' | 'gender' | 'race' | 'identity' | 'realm' | 'spiritRoot' | 'appearance', value: string]; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const fields = [ {key:'name',label:'姓名',max:128}, {key:'gender',label:'性别',max:512}, {key:'race',label:'种族',max:512}, {key:'identity',label:'身份',max:8192} ] as const;
</script>

<template>
  <div class="cc-mode">
    <span class="cc-mode__label">模式 <HelpHint label="开局模式">{{ modeLabels.simple }}：{{ modeDescriptions.simple }} {{ modeLabels.normal }}：{{ modeDescriptions.normal }} {{ modeLabels.hard }}：{{ modeDescriptions.hard }}</HelpHint></span>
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
  <div class="cc-form-grid cc-protagonist-form">
    <PresetField
      v-for="field in fields"
      :key="field.key"
      :label="field.label"
      :input-id="`cc-${field.key}`"
      :required="field.key === 'name'"
      :disabled="disabled"
      @preset="emit('field', `protagonist.${field.key}`)"
    >
      <textarea
        v-if="field.key === 'identity'"
        :id="`cc-${field.key}`"
        :value="draft.protagonist[field.key]"
        :maxlength="field.max"
        rows="2"
        :disabled="disabled"
        @input="emit('input', field.key, ($event.target as HTMLTextAreaElement).value)"
      />
      <input
        v-else
        :id="`cc-${field.key}`"
        :value="draft.protagonist[field.key]"
        :maxlength="field.max"
        :required="field.key === 'name'"
        :disabled="disabled"
        :list="field.key === 'gender' ? 'cc-genders' : undefined"
        @input="emit('input', field.key, ($event.target as HTMLInputElement).value)"
      >
    </PresetField>
    <PresetField
      label="境界"
      input-id="cc-realm"
      :disabled="disabled"
      @preset="emit('field', 'protagonist.realm')"
    >
      <select
        v-if="draft.mode === 'normal'"
        id="cc-realm"
        :value="draft.protagonist.realm"
        :disabled="disabled"
        @change="emit('input', 'realm', ($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="realm in OPENING_NORMAL_REALMS"
          :key="realm"
        >
          {{ realm }}
        </option>
      </select>
      <input
        v-else
        id="cc-realm"
        :value="draft.protagonist.realm"
        maxlength="512"
        :disabled="disabled || draft.mode === 'hard'"
        @input="emit('input', 'realm', ($event.target as HTMLInputElement).value)"
      >
    </PresetField>
    <PresetField
      v-if="draft.mode === 'simple'"
      label="灵根"
      input-id="cc-spiritRoot"
      :disabled="disabled"
      @preset="emit('field', 'protagonist.spiritRoot')"
    >
      <textarea
        id="cc-spiritRoot"
        :value="draft.protagonist.spiritRoot"
        maxlength="8192"
        rows="2"
        :disabled="disabled"
        @input="emit('input', 'spiritRoot', ($event.target as HTMLTextAreaElement).value)"
      />
    </PresetField>
    <div
      v-else
      class="cc-field cc-field--full"
    >
      <div class="cc-field__heading">
        <span>灵根</span>
        <button
          type="button"
          class="cc-preset-trigger"
          aria-label="选择灵根预设"
          :disabled="disabled"
          @click="emit('field', 'protagonist.spiritRoot')"
        >
          <CcIcon name="library" />选预设
        </button>
      </div>
      <RandomTools
        :draft="draft"
        :version="version"
        kind="root"
        :disabled="disabled"
        @change="(next, rolled) => emit('random', next, rolled)"
        @error="emit('error', $event)"
      />
    </div>
    <PresetField
      class="cc-field--full"
      label="容貌描述"
      input-id="cc-appearance"
      :disabled="disabled"
      @preset="emit('field', 'protagonist.appearance')"
    >
      <textarea
        id="cc-appearance"
        :value="draft.protagonist.appearance"
        maxlength="8192"
        rows="3"
        :disabled="disabled"
        @input="emit('input', 'appearance', ($event.target as HTMLTextAreaElement).value)"
      />
      <small>{{ draft.protagonist.appearance.length }} / 8192</small>
    </PresetField>
  </div>
  <datalist id="cc-genders">
    <option value="女" />
    <option value="男" />
  </datalist>
</template>
