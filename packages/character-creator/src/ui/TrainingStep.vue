<script setup lang="ts">
import { ccText } from '../i18n';
import { computed, ref } from 'vue';
import type { OpeningCoreVersion } from '@daoyuan/content/versioning/cards';
import type { Companion, Fortune, Technique } from '@daoyuan/domain/opening/contracts';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { openingModeRules } from '@daoyuan/rules/opening';
import CcIcon from './CcIcon.vue';
import FortuneBoard from './FortuneBoard.vue';
import ItemEditorDialog from './ItemEditorDialog.vue';
import PresetButton from './PresetButton.vue';
import { presetTitleFor } from './fields';

type Kind = 'techniques' | 'fortunes';
const props = defineProps<{ draft: OpeningDraft; version: OpeningCoreVersion; disabled: boolean }>();
const emit = defineEmits<{ add: [kind: Kind, item: Technique | Fortune]; replace: [kind: Kind, index: number, item: Technique | Fortune]; remove: [kind: Kind, index: number]; field: [field: 'protagonist.techniques' | 'protagonist.fortunes']; random: [draft: OpeningDraft, rolled: boolean, picked?: { name: string; selected: boolean }]; error: [error: unknown] }>();
const rules = computed(() => openingModeRules(props.draft.mode));
const editor = ref<{ kind: Kind; index?: number } | null>(null);
/** One row at a time opens to its full description. */
const openRow = ref<string | null>(null);
const error = ref('');
function save(item: Technique | Fortune | Companion) {
  if (!editor.value || !('description' in item)) return;
  const { kind, index } = editor.value;
  if (index !== undefined && props.draft.protagonist[kind].some((other, otherIndex) => otherIndex !== index && other.name === item.name)) { error.value = ccText('An item with this name exists. Choose another name or edit the existing item.'); return; }
  if (index === undefined) emit('add', kind, item); else emit('replace', kind, index, item);
  editor.value = null; error.value = '';
}
function open(kind: Kind, index?: number) { editor.value = { kind, index }; error.value = ''; }
function close() { editor.value = null; error.value = ''; }
function addLabel(kind: Kind) { return kind === 'techniques' ? ccText('Add technique') : ccText('Add fortune'); }
function editorTitle(kind: Kind, index?: number) { return index === undefined ? addLabel(kind) : `${ccText('Edit ')}${props.draft.protagonist[kind][index]?.name ?? ''}`; }
function meta(kind: Kind, item: Technique | Fortune) {
  if (kind !== 'techniques') return '';
  const technique = item as Technique;
  return [technique.type || ccText('Unknown type'), technique.realm || ccText('Untrained'), `${ccText('Proficiency')} ${technique.proficiency ?? 0}%`].join(' · ');
}
</script>

<template>
  <FortuneBoard
    :draft="draft"
    :version="version"
    :disabled="disabled"
    @change="(next, rolled, picked) => emit('random', next, rolled, picked)"
    @preset="emit('field', 'protagonist.fortunes')"
    @error="emit('error', $event)"
  />
  <template
    v-for="kind in ['techniques', 'fortunes'] as const"
    :key="kind"
  >
    <section
      v-if="kind === 'techniques' || rules.manualFortunes || draft.protagonist.fortunes.length"
      class="cc-panel"
      :aria-labelledby="`cc-${kind}-heading`"
    >
      <div class="cc-panel__head">
        <h2
          :id="`cc-${kind}-heading`"
          class="cc-panel__title"
        >
          {{ kind === 'techniques' ? ccText('Techniques') : ccText('Custom fortunes') }}<span class="cc-panel__count">{{ draft.protagonist[kind].length }}</span>
        </h2>
        <span class="cc-spacer" />
        <PresetButton
          v-if="kind === 'techniques'"
          :label="presetTitleFor('protagonist.techniques')"
          icon-only
          :disabled="disabled"
          @click="emit('field', 'protagonist.techniques')"
        />
      </div>
      <p
        v-if="kind === 'fortunes' && !rules.manualFortunes"
        class="cc-panel__note"
      >
        {{ ccText('This mode uses the original fortune rolls above. Added fortunes are skipped.') }}
      </p>
      <article
        v-for="(item, index) in draft.protagonist[kind]"
        :key="`${kind}:${index}`"
        class="cc-row"
        :class="{ 'cc-row--open': openRow === `${kind}:${index}` }"
      >
        <button
          type="button"
          class="cc-row__main"
          :aria-expanded="openRow === `${kind}:${index}`"
          :aria-controls="`cc-${kind}-${index}-text`"
          :aria-labelledby="`cc-${kind}-${index}-name`"
          :aria-describedby="meta(kind, item) ? `cc-${kind}-${index}-meta cc-${kind}-${index}-text` : `cc-${kind}-${index}-text`"
          @click="openRow = openRow === `${kind}:${index}` ? null : `${kind}:${index}`"
        >
          <span class="cc-row__title">
            <span :id="`cc-${kind}-${index}-name`">{{ item.name }}</span>
            <span
              v-if="meta(kind, item)"
              :id="`cc-${kind}-${index}-meta`"
              class="cc-row__meta"
            >{{ meta(kind, item) }}</span>
          </span>
          <span
            :id="`cc-${kind}-${index}-text`"
            class="cc-row__text"
          >{{ item.description || ccText('No description') }}</span>
          <CcIcon
            class="cc-chevron"
            name="chevron"
          />
        </button>
        <div class="cc-row__actions">
          <button
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :disabled="disabled"
            :aria-label="`${ccText('Edit ')}${item.name}`"
            :title="`${ccText('Edit ')}${item.name}`"
            @click="open(kind, index)"
          >
            <CcIcon name="edit" />
          </button>
          <button
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :disabled="disabled"
            :aria-label="`${ccText('Delete ')}${item.name}`"
            :title="`${ccText('Delete ')}${item.name}`"
            @click="emit('remove', kind, index)"
          >
            <CcIcon name="trash" />
          </button>
        </div>
      </article>
      <button
        v-if="kind === 'techniques' || rules.manualFortunes"
        type="button"
        class="cc-add-row"
        :disabled="disabled"
        :aria-label="addLabel(kind)"
        @click="open(kind)"
      >
        <CcIcon name="plus" />{{ addLabel(kind) }}
        <span class="cc-add-row__hint">{{ kind === 'techniques' ? ccText('Name, type, realm and proficiency') : ccText('Name and effect') }}</span>
      </button>
    </section>
  </template>
  <ItemEditorDialog
    v-if="editor"
    :key="`${editor.kind}:${editor.index ?? 'new'}`"
    :kind="editor.kind === 'techniques' ? 'technique' : 'fortune'"
    :title="editorTitle(editor.kind, editor.index)"
    :item="editor.index === undefined ? undefined : draft.protagonist[editor.kind][editor.index]"
    :disabled="disabled"
    :error="error"
    @save="save"
    @close="close"
  />
</template>
