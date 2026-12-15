<script setup lang="ts">
import { textLimit } from './text-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { ccText } from '../i18n';
import { computed, useId } from 'vue';
import { OPENING_TEXT_MAX_LENGTH, validateOpeningFirstText } from '@daoyuan/domain/opening/contracts';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import CcIcon from './CcIcon.vue';

/** Two self-explaining option cards, then one editor panel for the scene or the first turn. */
const props = defineProps<{ draft: OpeningDraft; disabled: boolean }>();
const emit = defineEmits<{ kind: [kind: 'fixed' | 'generated']; text: [text: string]; preset: [] }>();
const id = useId();
// What Start would refuse in a written fixed first turn, named at the field. An empty one is only unfinished.
const formatIssues = computed(() => props.draft.opening.kind === 'fixed'
  ? validateOpeningFirstText(props.draft.opening.text).filter((code) => code !== 'openingTextEmpty') : []);
const options = [
  { kind: 'generated' as const, icon: 'sparkles' as const, get title() { return ccText('Generated opening'); }, get text() { return ccText('Generate the first turn from the scene and character settings. The scene can be empty.'); } },
  { kind: 'fixed' as const, icon: 'file' as const, get title() { return ccText('Fixed opening'); }, get text() { return ccText('Use this text unchanged as the first turn, as plain text.'); } },
];
</script>

<template>
  <div
    class="cc-options"
    role="group"
    :aria-label="ccText('Opening type')"
  >
    <button
      v-for="option in options"
      :key="option.kind"
      type="button"
      class="cc-option"
      :aria-pressed="draft.opening.kind === option.kind"
      :aria-labelledby="`${id}-${option.kind}`"
      :aria-describedby="`${id}-${option.kind}-text`"
      :disabled="disabled"
      @click="draft.opening.kind !== option.kind && emit('kind', option.kind)"
    >
      <span
        class="cc-option__icon"
        aria-hidden="true"
      ><CcIcon :name="option.icon" /></span>
      <span
        :id="`${id}-${option.kind}`"
        class="cc-option__title"
      >{{ option.title }}</span>
      <span
        class="cc-radio"
        aria-hidden="true"
      ><span
        v-if="draft.opening.kind === option.kind"
        class="cc-radio__fill"
      /></span>
      <span
        :id="`${id}-${option.kind}-text`"
        class="cc-option__text"
      >{{ option.text }}</span>
    </button>
  </div>
  <section class="cc-panel cc-editor-panel">
    <div class="cc-panel__head">
      <label
        for="cc-opening-text"
        class="cc-panel__title"
      >{{ draft.opening.kind === 'generated' ? ccText('Opening scene') : ccText('First turn text') }}</label>
      <span class="cc-panel__sub">{{ draft.opening.kind === 'generated' ? ccText('Optional') : ccText('Plain text or basic Markdown') }}</span>
      <span class="cc-spacer" />
      <button
        type="button"
        class="cc-button cc-button--ghost cc-button--sm"
        :aria-label="ccText('Select {label} preset', { label: draft.opening.kind === 'generated' ? ccText('Opening scene') : ccText('First turn text') })"
        :disabled="disabled"
        @click="emit('preset')"
      >
        <CcIcon name="library" />{{ ccText('Presets') }}
      </button>
    </div>
    <textarea
      id="cc-opening-text"
      class="cc-editor-panel__text"
      :value="draft.opening.kind === 'fixed' ? draft.opening.text : draft.opening.scene"
      v-bind="textLimit(OPENING_TEXT_MAX_LENGTH)"
      :placeholder="draft.opening.kind === 'generated' ? ccText('Leave empty to use only the character and training settings') : ccText('Write the first turn')"
      rows="9"
      :disabled="disabled"
      :aria-invalid="formatIssues.length ? 'true' : undefined"
      :aria-describedby="formatIssues.length ? `${id}-issues` : undefined"
      @input="emit('text', ($event.target as HTMLTextAreaElement).value)"
    />
    <div
      v-if="formatIssues.length"
      :id="`${id}-issues`"
      class="cc-state cc-state--issue cc-editor-panel__issues"
    >
      <CcIcon name="alert" />
      <ul class="cc-state__list">
        <li
          v-for="code in formatIssues"
          :key="code"
        >
          {{ ccText(code) }}
        </li>
      </ul>
    </div>
    <div class="cc-panel__foot">
      <span class="cc-quiet">{{ draft.opening.kind === 'generated' ? ccText('Combined with the character, training and companion settings') : ccText('Written unchanged as the first turn') }}</span>
      <span class="cc-spacer" />
      <span class="cc-meter__text">{{ codePointLength(draft.opening.kind === 'fixed' ? draft.opening.text : draft.opening.scene) }} / {{ OPENING_TEXT_MAX_LENGTH.toLocaleString('en') }}</span>
    </div>
  </section>
</template>
