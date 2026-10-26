<script setup lang="ts">
import { ccText } from '../i18n';
import {
  OPENING_LINE_MAX_LENGTH,
  OPENING_NAME_MAX_LENGTH,
  OPENING_PARAGRAPH_MAX_LENGTH,
  type Mode,
} from '@daoyuan/domain/opening/contracts';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import { OPENING_NORMAL_REALMS } from '@daoyuan/rules/opening';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import PresetButton from './PresetButton.vue';
import HelpHint from './HelpHint.vue';
import RandomTools from './RandomTools.vue';
import PresetField from './PresetField.vue';
import { modeDescriptions, modeLabels } from './fields';
defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ mode: [mode: Mode]; field: [field: AtomicField]; input: [field: 'name' | 'gender' | 'race' | 'identity' | 'realm' | 'spiritRoot' | 'appearance', value: string]; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const fields = [ {key:'name',get label() { return ccText('Name'); },max:OPENING_NAME_MAX_LENGTH}, {key:'gender',get label() { return ccText('Gender'); },max:OPENING_LINE_MAX_LENGTH}, {key:'race',get label() { return ccText('Race'); },max:OPENING_LINE_MAX_LENGTH}, {key:'identity',get label() { return ccText('Identity'); },max:OPENING_PARAGRAPH_MAX_LENGTH} ] as const;
</script>

<template>
  <div class="cc-mode">
    <span class="cc-mode__label">
      {{ ccText('Mode') }}
      <HelpHint :label="ccText('Opening mode')">
        <template
          v-for="(label, mode, index) in modeLabels"
          :key="mode"
        ><br v-if="index">{{ ccText('{mode}: {description}', { mode: label, description: modeDescriptions[mode] }) }}</template>
      </HelpHint>
    </span>
    <div
      class="cc-segmented"
      role="group"
      :aria-label="ccText('Opening mode')"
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
      :label="ccText('Realm')"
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
        :maxlength="OPENING_LINE_MAX_LENGTH"
        :disabled="disabled || draft.mode === 'hard'"
        @input="emit('input', 'realm', ($event.target as HTMLInputElement).value)"
      >
    </PresetField>
    <PresetField
      v-if="draft.mode === 'simple'"
      :label="ccText('Spirit root')"
      input-id="cc-spiritRoot"
      :disabled="disabled"
      @preset="emit('field', 'protagonist.spiritRoot')"
    >
      <textarea
        id="cc-spiritRoot"
        :value="draft.protagonist.spiritRoot"
        :maxlength="OPENING_PARAGRAPH_MAX_LENGTH"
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
        <span>{{ ccText('Spirit root') }}</span>
        <PresetButton
          :label="ccText('Select spirit root preset')"
          icon-only
          :disabled="disabled"
          @click="emit('field', 'protagonist.spiritRoot')"
        />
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
      :label="ccText('Appearance description')"
      input-id="cc-appearance"
      :disabled="disabled"
      @preset="emit('field', 'protagonist.appearance')"
    >
      <textarea
        id="cc-appearance"
        :value="draft.protagonist.appearance"
        :maxlength="OPENING_PARAGRAPH_MAX_LENGTH"
        rows="3"
        :disabled="disabled"
        @input="emit('input', 'appearance', ($event.target as HTMLTextAreaElement).value)"
      />
      <small>{{ draft.protagonist.appearance.length }} / {{ OPENING_PARAGRAPH_MAX_LENGTH }}</small>
    </PresetField>
  </div>
  <datalist id="cc-genders">
    <option
      value="女"
      :label="ccText('Female')"
    />
    <option
      value="男"
      :label="ccText('Male')"
    />
  </datalist>
</template>
