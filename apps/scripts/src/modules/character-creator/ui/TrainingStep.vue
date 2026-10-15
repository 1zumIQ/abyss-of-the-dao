<script setup lang="ts">
import { ccText } from '../i18n';
import { ref } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/catalog/versioning/cards';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';
import HelpHint from './HelpHint.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import RandomTools from './RandomTools.vue';
import { presetTitleFor } from './fields';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ add: [kind: 'techniques' | 'fortunes', item: Technique | Fortune]; replace: [kind: 'techniques' | 'fortunes', index: number, item: Technique | Fortune]; remove: [kind: 'techniques' | 'fortunes', index: number]; field: [field: 'protagonist.techniques' | 'protagonist.fortunes']; random: [draft: OpeningDraft, rolled: boolean]; error: [error: unknown] }>();
const editor = ref<{ kind: 'techniques' | 'fortunes'; index?: number } | null>(null);
const error = ref('');
function save(item: Technique | Fortune | Companion) {
  if (!editor.value || !('description' in item)) return;
  const { kind, index } = editor.value;
  if (index !== undefined && props.draft.protagonist[kind].some((other, otherIndex) => otherIndex !== index && other.name === item.name)) { error.value = ccText('An item with this name exists. Choose another name or edit the existing item.'); return; }
  if (index === undefined) emit('add', kind, item); else emit('replace', kind, index, item);
  editor.value = null; error.value = '';
}
function open(kind: 'techniques' | 'fortunes', index?: number) { editor.value = { kind, index }; error.value = ''; }
</script>

<template>
  <section
    v-for="kind in ['techniques', 'fortunes'] as const"
    :key="kind"
    class="cc-list-section"
  >
    <div class="cc-section-heading">
      <h2>
        {{ kind === 'techniques' ? ccText('Techniques') : ccText('Custom fortunes') }} <span class="cc-count">{{ draft.protagonist[kind].length }}</span>
        <HelpHint
          v-if="kind === 'fortunes' && draft.mode !== 'simple'"
          :label="ccText('Custom fortunes')"
        >
          {{ ccText('This mode uses the original fortune rolls below. You can browse fortune presets, but additions are skipped.') }}
        </HelpHint>
      </h2>
      <div class="cc-item-actions">
        <PresetButton
          :disabled="disabled"
          :label="presetTitleFor(`protagonist.${kind}`)"
          @click="emit('field', `protagonist.${kind}`)"
        />
        <button
          v-if="kind === 'techniques' || draft.mode === 'simple'"
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="ccText('Add {kind}', { kind: kind === 'techniques' ? ccText('Techniques') : ccText('Fortunes') })"
          @click="open(kind)"
        >
          <CcIcon name="plus" />{{ ccText('Add') }}
        </button>
      </div>
    </div>
    <p
      v-if="!draft.protagonist[kind].length && editor?.kind !== kind"
      class="cc-muted cc-list-empty"
    >
      {{ kind === 'techniques' ? ccText('No techniques yet') : draft.mode === 'simple' ? ccText('No fortunes yet') : ccText('No custom fortunes. Use the original rolls.') }}
    </p>
    <article
      v-for="(item, index) in draft.protagonist[kind]"
      :key="`${kind}:${index}`"
      class="cc-list-item"
    >
      <div>
        <h3>{{ item.name }}</h3>
        <p class="cc-prose">
          {{ item.description }}
        </p>
        <p
          v-if="'proficiency' in item && item.proficiency !== undefined"
          class="cc-muted"
        >
          {{ ccText('Proficiency') }} {{ item.proficiency }}%
        </p>
      </div>
      <div class="cc-item-actions">
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`${ccText('Edit ')}${item.name}`"
          @click="open(kind, index)"
        >
          <CcIcon name="edit" />{{ ccText('Edit ') }}
        </button>
        <button
          type="button"
          class="cc-text-button"
          :disabled="disabled"
          :aria-label="`${ccText('Delete ')}${item.name}`"
          @click="emit('remove', kind, index)"
        >
          <CcIcon name="trash" />{{ ccText('Delete ') }}
        </button>
      </div>
    </article>
    <div v-if="editor?.kind === kind">
      <NamedItemEditor
        :key="`${kind}:${editor.index ?? 'new'}`"
        :kind="kind === 'techniques' ? 'technique' : 'fortune'"
        :item="editor.index === undefined ? undefined : draft.protagonist[kind][editor.index]"
        :disabled="disabled"
        @save="save"
        @cancel="editor = null"
      />
      <p
        v-if="error"
        class="cc-error"
        role="alert"
      >
        {{ error }}
      </p>
    </div>
  </section>
  <RandomTools
    :draft="draft"
    :version="version"
    kind="fortune"
    :disabled="disabled"
    @change="(next, rolled) => emit('random', next, rolled)"
    @error="emit('error', $event)"
  />
</template>
