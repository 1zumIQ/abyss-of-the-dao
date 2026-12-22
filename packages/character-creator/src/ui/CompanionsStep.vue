<script setup lang="ts">
import { ccText } from '../i18n';
import { ref } from 'vue';
import type { Companion, Fortune, Mode, Technique } from '@daoyuan/domain/opening/contracts';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { openingModeRules } from '@daoyuan/rules/opening';
import CcIcon from './CcIcon.vue';
import ItemEditorDialog from './ItemEditorDialog.vue';
import { companionFields, modeLabels } from './fields';

defineProps<{ draft: OpeningDraft; selected?: number; disabled: boolean }>();
const emit = defineEmits<{ select: [index: number]; add: [item: Companion]; update: [item: Companion]; remove: [index: number]; field: [field: AtomicField, apply?: (value: unknown) => void]; mode: [mode: Mode] }>();
const adding = ref(false);
const editing = ref(false);
/** A card opens from its name line to every filled profile field, so a companion can be read without the editor.
    Opening, editing or browsing presets for a card makes it the companion field presets apply to. */
const openCard = ref<number | null>(null);
const PROFILE = companionFields.filter((field) => field.multiline);
function profile(item: Companion) { return PROFILE.map((field) => ({ key: field.key, label: field.label, value: item[field.key as keyof Companion]?.trim() ?? '' })).filter((field) => field.value); }
function save(item: Companion | Technique | Fortune) { if (adding.value) emit('add', item); else emit('update', item); adding.value = false; editing.value = false; }
function meta(item: Companion) { return [item.gender, item.race, item.realm, item.age].filter((value) => value?.trim()).join(' · '); }
function summary(item: Companion) { return [item.personality, item.backstory, item.abilities, item.appearance, item.clothing].find((value) => value?.trim()) ?? ''; }
function toggle(index: number) { openCard.value = openCard.value === index ? null : index; emit('select', index); }
function edit(index: number) { emit('select', index); adding.value = false; editing.value = true; }
function close() { adding.value = false; editing.value = false; }
function profilePresets(index: number) { emit('select', index); emit('field', 'companion'); }
</script>

<template>
  <template v-if="openingModeRules(draft.mode).companions">
    <div
      class="cc-companions"
      role="group"
      :aria-label="ccText('Companion list')"
    >
      <article
        v-for="(item, index) in draft.companions"
        :key="index"
        class="cc-companion"
        :class="{ 'cc-companion--open': openCard === index }"
        :aria-labelledby="`cc-companion-${index}-name`"
      >
        <button
          type="button"
          class="cc-companion__main"
          :aria-expanded="openCard === index"
          :aria-controls="`cc-companion-${index}-profile`"
          :aria-labelledby="`cc-companion-${index}-name`"
          :aria-describedby="meta(item) ? `cc-companion-${index}-meta` : undefined"
          @click="toggle(index)"
        >
          <span class="cc-companion__title">
            <span
              :id="`cc-companion-${index}-name`"
              class="cc-companion__name"
            >{{ item.name }}</span>
            <span
              v-if="meta(item)"
              :id="`cc-companion-${index}-meta`"
              class="cc-companion__meta"
            >{{ meta(item) }}</span>
          </span>
          <span
            v-if="summary(item) && openCard !== index"
            class="cc-companion__text"
          >{{ summary(item) }}</span>
          <CcIcon
            class="cc-chevron"
            name="chevron"
          />
        </button>
        <div class="cc-companion__actions">
          <button
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :disabled="disabled"
            :aria-label="ccText('Companion profile presets')"
            :title="ccText('Companion profile presets')"
            @click="profilePresets(index)"
          >
            <CcIcon name="library" />
          </button>
          <button
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :disabled="disabled"
            :aria-label="`${ccText('Edit ')}${item.name}`"
            :title="`${ccText('Edit ')}${item.name}`"
            @click="edit(index)"
          >
            <CcIcon name="edit" />
          </button>
          <button
            type="button"
            class="cc-icon-button cc-icon-button--sm"
            :disabled="disabled"
            :aria-label="`${ccText('Delete ')}${item.name}`"
            :title="`${ccText('Delete ')}${item.name}`"
            @click="emit('remove', index)"
          >
            <CcIcon name="trash" />
          </button>
        </div>
        <p
          v-if="openCard === index && !profile(item).length"
          :id="`cc-companion-${index}-profile`"
          class="cc-companion__profile cc-muted"
        >
          {{ ccText('No description') }}
        </p>
        <dl
          v-else-if="openCard === index"
          :id="`cc-companion-${index}-profile`"
          class="cc-companion__profile"
        >
          <div
            v-for="field in profile(item)"
            :key="field.key"
          >
            <dt>{{ field.label }}</dt>
            <dd>{{ field.value }}</dd>
          </div>
        </dl>
      </article>
      <button
        type="button"
        class="cc-companion cc-companion--add"
        :aria-label="ccText('Add companion')"
        :disabled="disabled"
        @click="adding = true; editing = false"
      >
        <span
          class="cc-companion__plus"
          aria-hidden="true"
        ><CcIcon name="plus" /></span>
        <span>
          <span class="cc-companion__add-title">{{ ccText('Add companion') }}</span>
          <span class="cc-companion__add-text">{{ ccText('Add a companion manually or select a companion preset.') }}</span>
        </span>
      </button>
    </div>
    <ItemEditorDialog
      v-if="adding || (editing && selected !== undefined && draft.companions[selected])"
      :key="adding ? 'new' : selected"
      kind="companion"
      :title="adding ? ccText('Add companion') : `${ccText('Edit ')}${draft.companions[selected!]!.name}`"
      :item="adding ? undefined : draft.companions[selected!]"
      :disabled="disabled"
      @save="save"
      @close="close"
      @field="(field, apply) => emit('field', `companion.${field}` as AtomicField, apply)"
    />
  </template>
  <template v-else>
    <div
      class="cc-banner"
      role="note"
    >
      <CcIcon name="info" />
      <div class="cc-banner__text">
        <p class="cc-banner__title">
          {{ ccText('{mode} mode does not allow companions', { mode: modeLabels[draft.mode] }) }}
        </p>
        <p class="cc-banner__body">
          {{ ccText('Switch to Easy mode to add companions. Spirit roots and fortunes also become free choices, and rolled results are not kept.') }}
        </p>
      </div>
      <button
        type="button"
        class="cc-button cc-button--outline cc-button--sm"
        :disabled="disabled"
        @click="emit('mode', 'simple')"
      >
        {{ ccText('Switch to Easy mode') }}
      </button>
    </div>
    <div
      class="cc-companions cc-companions--placeholder"
      aria-hidden="true"
    >
      <span class="cc-companion" />
      <span class="cc-companion" />
    </div>
  </template>
</template>
