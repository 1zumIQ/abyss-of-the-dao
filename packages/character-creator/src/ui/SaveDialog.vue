<script lang="ts">
/** What the stored draft holds next to the edits on the page. */
export type DraftBackup = 'original' | 'earlier' | 'uncertain';
</script>

<script setup lang="ts">
import { textLimit } from './text-limit';
import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import { codePointLength, truncateCodePoints } from '@daoyuan/schema/text';
import { ccText, CreatorError, type CreatorMessage } from '../i18n';
import { creatorFailureOf, isCreatorFailure, type CreatorFeedback } from '../diagnostics';
import FailureDetails from './FailureDetails.vue';
import { computed, ref, useId, watch } from 'vue';
import type { z } from 'zod';
import { openingSchemaIssueCode } from '@daoyuan/domain/opening/issues';
import { v7 as uuidv7 } from 'uuid';
import { systemTimers } from '@daoyuan/effect-kit/timer-port';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { encodeOpeningPreset, encodeOpeningPresetCollection, type OpeningPresetData } from '@daoyuan/domain/opening/contracts';
import { getOpeningEffectiveFortunes, getOpeningEffectiveSpiritRoot } from '@daoyuan/rules/opening';
import { type OpeningDraft } from '@daoyuan/domain/opening/draft';
import type { CharacterCreatorHost } from '../host/character-creator-host';
import { decodeOpeningPresetImport } from '../persistence/legacy-presets';
import CreatorDialog from './CreatorDialog.vue';
import { fieldStep, steps } from './fields';
/**
 * `draftBackup` says what the stored draft holds: an unreadable `original`, an `earlier` copy than edits that
 * were definitely not written, or an `uncertain` one that may or may not include them.
 */
const props = withDefaults(defineProps<{ draft: OpeningDraft; host: CharacterCreatorHost; disabled: boolean; hasError: boolean; draftBackup?: DraftBackup }>(), { draftBackup: 'original' });
const id = useId();
// Null when nothing is stored for this chat; undefined when storage cannot say.
const storedDraft = (() => { try { return props.host.rawDraft(); } catch { return undefined; } })();
const backupText = computed(() => {
  if (storedDraft === null) return ccText('Nothing is saved for this chat in this browser yet, so there is no draft backup. Export the current configuration to keep your edits.');
  if (props.draftBackup === 'earlier') return ccText('The edits on this page are not saved and are not in the draft backup, which holds the copy last saved in this browser. Export the current configuration to keep them.');
  if (props.draftBackup === 'uncertain') return ccText('Your latest edits may not be in the draft backup, which holds what this browser last stored for this chat. Export the current configuration to keep them.');
  return ccText('The unreadable draft’s original content is preserved. Export a backup before confirming a reset.');
});
const emit = defineEmits<{ close: []; select: [preset: OpeningPresetData]; reset: []; save: [] }>();
/** A default preset name the preset contract accepts: normalized, trimmed and within the limit with its suffix. */
function defaultLabel(name: string): string {
  const suffix = ccText('’s opening');
  const base = truncateCodePoints(name.normalize('NFC').trim(), IMAGE_NAME_MAX_LENGTH - codePointLength(suffix)).trimEnd();
  return base ? `${base}${suffix}` : ccText('My opening');
}
const label = ref(defaultLabel(props.draft.protagonist.name));
const imported = ref<OpeningPresetData[]>([]);
const error = ref<CreatorFeedback | null>(null);
const resetRequested = ref(false);
watch(() => props.disabled, (disabled) => { if (disabled) resetRequested.value = false; });
const legacy = props.host.legacyPresets();
function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  // Revoke after the click's download has taken the URL.
  systemTimers.setTimeout(() => { URL.revokeObjectURL(url); }, 0);
}
function report(errorValue: unknown) {
  const issue = presetIssue(errorValue, 'The preset cannot be imported. Correct {section}: {reason}');
  if (issue) error.value = issue;
  else if (errorValue instanceof SyntaxError) error.value = { key: 'The file is not readable JSON. Select an exported preset file.' };
  else if (errorValue instanceof Error && errorValue.name === 'ZodError') error.value = { key: 'The preset is invalid. Check names, required fields, and lengths. Your draft is unchanged.' };
  else error.value = creatorFailureOf(errorValue, 'The file operation did not complete.', { operation: 'file', outcome: 'draft-unchanged' });
}
/** A preset rule the values break, named by the editor section that holds the field. */
function presetIssue(errorValue: unknown, key: CreatorMessage['key']): CreatorMessage | null {
  if (!(errorValue instanceof Error) || errorValue.name !== 'ZodError' || !('issues' in errorValue) || !Array.isArray(errorValue.issues)) return null;
  const issue = errorValue.issues[0] as z.core.$ZodIssue | undefined;
  // One preset, a preset of a collection and a legacy save each hold their fields under `values`.
  const field = issue?.path.slice(issue.path.indexOf('values') + 1).join('.');
  if (!issue?.path.includes('values') || !field) return null;
  const section = steps[fieldStep(field)]!.title;
  return { key, params: { section, reason: ccText(openingSchemaIssueCode(issue)) } };
}
function exportDraft() {
  try {
    emit('save');
    const { mode, companions, opening } = props.draft;
    const values = { protagonist: props.draft.protagonist, companions, opening };
    const protagonist = { ...values.protagonist, spiritRoot: getOpeningEffectiveSpiritRoot(props.draft), fortunes: getOpeningEffectiveFortunes(props.draft) };
    const metadata = { entryId: workshopEntryId(uuidv7()), displayName: label.value };
    const preset: OpeningPresetData = protagonist.name.trim()
      ? { ...metadata, scope: 'complete', values: { ...values, mode, protagonist } }
      : { ...metadata, scope: 'partial', values: { ...values, protagonist: { ...protagonist, name: undefined } } };
    download(`${label.value || ccText('Opening preset')}.json`, JSON.stringify(encodeOpeningPreset(preset), null, 2)); error.value = null;
  } catch (errorValue) {
    const issue = presetIssue(errorValue, 'The current configuration cannot be exported. Correct {section}: {reason}');
    if (issue) error.value = issue; else report(errorValue);
  }
}
async function readFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    imported.value = decodeOpeningPresetImport(await file.text()); error.value = null;
  } catch (errorValue) { report(errorValue); }
  finally { input.value = ''; }
}
function exportCollection() { try { download(ccText('opening-presets.json'), JSON.stringify(encodeOpeningPresetCollection(imported.value), null, 2)); } catch (errorValue) { report(errorValue); } }
function backup(which: 'draft' | 'legacy') {
  try { const raw = which === 'draft' ? props.host.rawDraft() : props.host.rawLegacyPresets(); if (!raw) throw new CreatorError('No original content is available to export.'); download(which === 'draft' ? ccText('chat-draft-backup.json') : ccText('legacy-save-backup.json'), raw); }
  catch (errorValue) { report(errorValue); }
}
function select(preset: OpeningPresetData) { emit('close'); emit('select', preset); }
</script>

<template>
  <CreatorDialog
    :title="ccText('Save and import')"
    @close="emit('close')"
  >
    <section class="cc-dialog-section">
      <h3>{{ ccText('Export and save') }}</h3>
      <p class="cc-muted">
        {{ ccText('Drafts are saved in this browser for each chat. Start game submits to Tavern. Export JSON files for importing or sharing; exported files omit chat identity and roll counts.') }}
      </p>
      <p
        v-if="draft.mode !== 'simple'"
        class="cc-note"
      >
        {{ ccText('Normal and Hard modes require new spirit root rolls after importing.') }}
      </p>
      <label class="cc-field">
        <span>{{ ccText('Preset name') }}</span>
        <input
          v-model="label"
          v-bind="textLimit(IMAGE_NAME_MAX_LENGTH)"
        >
      </label>
      <div class="cc-editor-actions">
        <button
          type="button"
          class="cc-button cc-button--primary"
          :aria-label="ccText('Export current configuration')"
          @click="exportDraft"
        >
          {{ ccText('Export') }}
        </button>
        <button
          type="button"
          class="cc-button cc-button--quiet"
          :disabled="disabled || hasError || !host.target"
          :aria-label="ccText('Save local draft')"
          @click="emit('save')"
        >
          {{ ccText('Save') }}
        </button>
      </div>
    </section>
    <section class="cc-dialog-section">
      <h3>{{ ccText('Import from file') }}</h3>
      <p class="cc-muted">
        {{ ccText('Import exported presets, preset collections, or original Jade Slip saves. Select a file, then choose one preset to load.') }}
      </p>
      <label class="cc-file-input">
        <span>{{ ccText('Select JSON file') }}</span>
        <input
          type="file"
          accept="application/json,.json"
          :disabled="disabled"
          @change="readFile"
        >
      </label>
      <article
        v-for="(preset, index) in imported"
        :key="index"
        class="cc-import-item"
      >
        <div>
          <strong>{{ preset.displayName }}</strong>
          <p class="cc-muted">
            {{ preset.scope === 'complete' ? ccText('Complete opening') : ccText('Partial combination') }} · {{ preset.values.protagonist?.name || ccText('Customizable character') }}
          </p>
        </div>
        <button
          type="button"
          class="cc-button"
          :disabled="disabled"
          @click="select(preset)"
        >
          {{ preset.scope === 'complete' ? ccText('Load opening') : ccText('Apply combination') }}
        </button>
      </article>
      <button
        v-if="imported.length > 1"
        type="button"
        class="cc-text-button"
        @click="exportCollection"
      >
        {{ ccText('Export collection') }}
      </button>
    </section>
    <section class="cc-dialog-section">
      <h3>{{ ccText('Original Jade Slip saves') }}</h3>
      <p
        v-if="legacy.warning"
        class="cc-note"
      >
        {{ ccText(legacy.warning) }}
      </p>
      <p
        v-else-if="!legacy.presets.length"
        class="cc-muted"
      >
        {{ ccText('This browser has no original saves.') }}
      </p>
      <article
        v-for="(preset, index) in legacy.presets"
        :key="index"
        class="cc-import-item"
      >
        <strong>{{ preset.displayName }}</strong>
        <button
          type="button"
          class="cc-button"
          :disabled="disabled"
          @click="select(preset)"
        >
          {{ ccText('Import') }}
        </button>
      </article>
      <button
        v-if="legacy.warning"
        type="button"
        class="cc-text-button"
        :aria-label="ccText('Export legacy save backup')"
        @click="backup('legacy')"
      >
        {{ ccText('Export backup') }}
      </button>
    </section>
    <section
      v-if="hasError"
      class="cc-dialog-section"
    >
      <h3>{{ ccText('Recover draft') }}</h3>
      <p
        :id="`${id}-backup`"
        class="cc-muted"
      >
        {{ backupText }}
      </p>
      <div class="cc-editor-actions">
        <button
          v-if="storedDraft !== null"
          type="button"
          class="cc-button"
          :aria-label="ccText('Export draft backup')"
          :aria-describedby="`${id}-backup`"
          @click="backup('draft')"
        >
          {{ ccText('Export backup') }}
        </button>
        <button
          type="button"
          class="cc-button cc-button--quiet"
          :disabled="disabled"
          @click="resetRequested = true"
        >
          {{ ccText('Reset draft') }}
        </button>
      </div>
      <div
        v-if="resetRequested"
        class="cc-note"
      >
        <p>{{ ccText('Reset permanently deletes this chat’s saved draft. Confirm you have exported a backup.') }}</p>
        <button
          type="button"
          class="cc-button"
          @click="resetRequested = false"
        >
          {{ ccText('Keep draft') }}
        </button>
        <button
          type="button"
          class="cc-button"
          :disabled="disabled"
          @click="emit('reset'); resetRequested = false; emit('close')"
        >
          {{ ccText('Confirm reset') }}
        </button>
      </div>
    </section>
    <p
      v-if="error"
      class="cc-error"
      role="alert"
    >
      {{ ccText(error.key, error.params) }}
    </p>
    <FailureDetails
      v-if="isCreatorFailure(error)"
      :failure="error"
    />
  </CreatorDialog>
</template>
