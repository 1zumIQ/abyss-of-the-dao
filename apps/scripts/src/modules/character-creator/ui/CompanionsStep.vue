<script setup lang="ts">
import { ccText } from '../i18n';
import { ref } from 'vue';
import type { Companion, Fortune, Technique } from '@daoyuan/catalog/opening/contracts';
import type { AtomicField } from '@daoyuan/catalog/opening/directory';
import type { OpeningDraft } from '@daoyuan/catalog/opening/rules';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';
import HelpHint from './HelpHint.vue';
import NamedItemEditor from './NamedItemEditor.vue';
import { summarizeValue } from './fields';
defineProps<{ draft: OpeningDraft; selected?: number; disabled: boolean }>();
const emit = defineEmits<{ select: [index: number]; add: [item: Companion]; update: [item: Companion]; remove: [index: number]; field: [field: AtomicField, apply?: (value: unknown) => void] }>();
const adding = ref(false);
const editing = ref(false);
function save(item: Companion | Technique | Fortune) { if (adding.value) emit('add', item); else emit('update', item); adding.value = false; editing.value = false; }
</script>

<template>
  <div class="cc-section-heading">
    <h2>
      {{ ccText('Companions') }} <span
        v-if="draft.mode === 'simple'"
        class="cc-count"
      >{{ draft.companions.length }}</span>
    </h2>
    <div class="cc-item-actions">
      <PresetButton
        :disabled="disabled"
        :label="ccText('Companion presets')"
        @click="emit('field', 'companions')"
      />
      <button
        v-if="draft.mode === 'simple'"
        type="button"
        class="cc-text-button"
        :disabled="disabled"
        :aria-label="ccText('Add companion')"
        @click="adding = true; editing = false"
      >
        <CcIcon name="plus" />{{ ccText('Add') }}
      </button>
    </div>
  </div>
  <div
    v-if="draft.mode !== 'simple'"
    class="cc-note cc-note--inline"
  >
    <CcIcon name="alert" />
    <span>{{ ccText('Companions are unavailable in this mode.') }}</span>
    <HelpHint :label="ccText('Companion limits')">
      {{ ccText('Normal and Hard modes do not allow companions. Switch to Easy to add them. You can still browse presets, but companion selections are skipped.') }}
    </HelpHint>
  </div>
  <template v-if="draft.mode === 'simple'">
    <div
      v-if="draft.companions.length"
      class="cc-companion-tabs"
      role="group"
      :aria-label="ccText('Companion list')"
    >
      <button
        v-for="(item, index) in draft.companions"
        :key="index"
        type="button"
        :aria-pressed="selected === index && !adding"
        @click="emit('select', index); adding = false; editing = false"
      >
        {{ item.name }}
      </button>
    </div>
    <div v-if="adding">
      <h3>{{ ccText('Add companion') }}</h3>
      <NamedItemEditor
        kind="companion"
        :disabled="disabled"
        @save="save"
        @cancel="adding = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
    </div>
    <template v-else-if="selected !== undefined && draft.companions[selected]">
      <div class="cc-section-heading">
        <h3>{{ draft.companions[selected]!.name }}</h3>
        <div class="cc-item-actions">
          <PresetButton
            :disabled="disabled"
            :label="ccText('Companion profile presets')"
            @click="emit('field', 'companion')"
          />
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            :aria-label="editing ? ccText('Collapse editor') : `${ccText('Edit ')}${draft.companions[selected]!.name}`"
            @click="editing = !editing"
          >
            <CcIcon :name="editing ? 'chevron' : 'edit'" />{{ editing ? ccText('Collapse') : ccText('Edit ') }}
          </button>
          <button
            type="button"
            class="cc-text-button"
            :disabled="disabled"
            :aria-label="`${ccText('Delete ')}${draft.companions[selected]!.name}`"
            @click="emit('remove', selected)"
          >
            <CcIcon name="trash" />{{ ccText('Delete ') }}
          </button>
        </div>
      </div>
      <NamedItemEditor
        v-if="editing"
        :key="selected"
        kind="companion"
        :item="draft.companions[selected]"
        :disabled="disabled"
        @save="save"
        @cancel="editing = false"
        @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
      />
      <p
        v-else
        class="cc-prose"
      >
        {{ summarizeValue(draft.companions[selected]) }}
      </p>
    </template>
    <div
      v-else
      class="cc-empty cc-empty--compact"
    >
      <span aria-hidden="true">◇</span>
      <p>{{ ccText('No companions yet.') }}</p>
      <p class="cc-muted">
        {{ ccText('Add a companion manually or select a companion preset.') }}
      </p>
    </div>
  </template>
</template>
