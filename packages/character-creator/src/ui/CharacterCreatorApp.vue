<script setup lang="ts">
import { ccText, creatorLocale, changeCreatorLocale, connectCreatorLocale } from '../i18n';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import { OPENING_TEXT_MAX_LENGTH, type Fortune, type Technique } from '@daoyuan/domain/opening/contracts';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { DEFAULT_OPENING_CORE_VERSION, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { workshopExactReleasePagePath } from '@daoyuan/content/workshop-identity';
import { useCharacterCreator, type CharacterCreatorOptions } from '../composables/use-character-creator';
import AtomicPicker from './AtomicPicker.vue';
import CcIcon from './CcIcon.vue';
import PresetButton from './PresetButton.vue';
import CompanionsStep from './CompanionsStep.vue';
import ConflictDialog from './ConflictDialog.vue';
import HelpHint from './HelpHint.vue';
import OpeningOverview from './OpeningOverview.vue';
import PresetGallery from './PresetGallery.vue';
import ProtagonistForm from './ProtagonistForm.vue';
import SaveDialog from './SaveDialog.vue';
import TrainingStep from './TrainingStep.vue';
import { steps, presetTitleFor } from './fields';
import PresetField from './PresetField.vue';
import FailureDetails from './FailureDetails.vue';
import { isCreatorFailure, needsDraftReload } from '../diagnostics';

const props = defineProps<{ options: CharacterCreatorOptions }>();
const { host, directoryClient } = props.options;
const {
  draft, step, selectedCompanion, directory, saved, saving, saveError, blockingError, status,
  busy, activeAction, canCancel, cancel, pending, recoveryAction, canRun, targetChanged, externalChange, history, conflict, skipped, issues, canEdit,
  edit, flush, applyPreset, applyAtom, resolveConflicts, changeMode, undo, run, reload, reset, reportError,
} = useCharacterCreator(props.options);
type PresetPage = { kind: 'gallery' } | { kind: 'atomic'; field: AtomicField; apply?: (value: unknown) => void };
const presetPage = shallowRef<PresetPage | null>(null);
const presetHeading = ref<HTMLElement>();
const presetTitleId = useId();
const presetTitle = computed(() => presetPage.value?.kind === 'atomic' ? presetTitleFor(presetPage.value.field) : ccText('Workshop presets'));
let returnFocus: HTMLElement | null = null;
let returnScroll = 0;
const saveDialog = ref(false);
const accessExpanded = ref(false);
const accessContainer = ref<HTMLElement>();
const accessClose = ref<HTMLButtonElement>();
const globalError = computed(() => blockingError.value || saveError.value);
const starting = computed(() => activeAction.value === 'start');
const showPendingBanner = computed(() => Boolean(pending.value) && !starting.value);
const showPendingStatus = computed(() => showPendingBanner.value && status.value !== globalError.value && (busy.value || isCreatorFailure(status.value)));
const feedbackStatus = computed(() => starting.value || showPendingStatus.value || status.value === globalError.value ? null : status.value);
const resumeLabel = computed(() => {
  if (activeAction.value === 'resume') {
    return ccText(recoveryAction.value === 'generate' ? 'Regenerating first turn…' : 'Continuing opening…');
  }
  return ccText(recoveryAction.value === 'generate' ? 'Regenerate first turn' : 'Continue opening');
});
const accessVisible = computed(() => accessExpanded.value && directory.value.status === 'access-required');
let accessTrigger: HTMLElement | null = null;
const editorHeading = ref<HTMLElement>();
const content = ref<HTMLElement>();
const stepNavigation = ref<HTMLElement>();
const version = host.target?.coreVersion ?? DEFAULT_OPENING_CORE_VERSION;
const saveLabel = computed(() => {
  if (targetChanged.value) return ccText('Chat changed');
  if (externalChange.value) return ccText('Another window has changes');
  if (globalError.value) return ccText('Draft could not be saved');
  if (pending.value) return ccText('Unfinished opening');
  if (!host.target) return ccText('Editing on this page only');
  if (saving.value) return ccText('Saving draft…');
  return ccText(saved.value ? 'Draft saved locally' : 'Draft not saved yet');
});
let unmountAccess: (() => void) | undefined;
let disconnectLocale: (() => void) | undefined;
onMounted(() => { disconnectLocale = connectCreatorLocale(); });
onBeforeUnmount(() => disconnectLocale?.());
watch(creatorLocale, (locale) => { document.documentElement.lang = locale; }, { immediate: true });
onMounted(() => { if (accessContainer.value) unmountAccess = directoryClient.mountAccess(accessContainer.value); });
onBeforeUnmount(() => unmountAccess?.());
watch(() => directory.value.status, (value) => { if (value === 'ready' && accessExpanded.value) void closeAccess(); });
function sourceUrl(packageId: string, releaseVersion: string) { return new URL(workshopExactReleasePagePath(packageId, releaseVersion), props.options.workshopOrigin).href; }
function refreshDirectory() { void directoryClient.refresh().catch(() => undefined); }
async function showAccess() {
  flush();
  accessTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  accessExpanded.value = true;
  await nextTick();
  if (content.value) content.value.scrollTop = 0;
  accessClose.value?.focus({ preventScroll: true });
}
async function closeAccess() {
  accessExpanded.value = false;
  await nextTick();
  (accessTrigger?.isConnected ? accessTrigger : presetHeading.value)?.focus({ preventScroll: true });
}
async function goToStep(index: number, problemField?: string) {
  step.value = index; presetPage.value = null; accessExpanded.value = false;
  await nextTick();
  const fieldId = problemField?.startsWith('protagonist.') ? `cc-${problemField.slice('protagonist.'.length)}` : undefined;
  const input = fieldId ? document.getElementById(fieldId) : null;
  (input ?? editorHeading.value)?.focus({ preventScroll: true });
  if (input) input.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  else if (content.value && stepNavigation.value) {
    content.value.scrollTop = 0;
    content.value.scrollTop = stepNavigation.value.getBoundingClientRect().top - content.value.getBoundingClientRect().top;
  }
}
async function openPresets(page: PresetPage) {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  returnScroll = content.value?.scrollTop ?? 0;
  presetPage.value = page;
  void directoryClient.load().catch(() => undefined);
  await nextTick();
  presetHeading.value?.focus({ preventScroll: true });
  if (content.value) content.value.scrollTop = 0;
}
function openField(field: AtomicField, apply?: (value: unknown) => void) {
  void openPresets({ kind: 'atomic', field, apply });
}
async function closePresets() {
  presetPage.value = null;
  accessExpanded.value = false;
  await nextTick();
  (returnFocus?.isConnected ? returnFocus : editorHeading.value)?.focus({ preventScroll: true });
  if (content.value) content.value.scrollTop = returnScroll;
}
async function openSaveDialog() {
  if (presetPage.value) await closePresets();
  flush();
  saveDialog.value = true;
}
async function reloadDraft() {
  presetPage.value = null;
  accessExpanded.value = false;
  await reload();
  await goToStep(step.value);
}
function selectPreset(preset: Parameters<typeof applyPreset>[0]) {
  if (applyPreset(preset)) void closePresets();
}
function selectAtom(field: AtomicField, value: unknown) {
  if (!canEdit.value) return;
  try {
    if (presetPage.value?.kind === 'atomic' && presetPage.value.apply) {
      presetPage.value.apply(value);
      status.value = { key: 'Filled the current field. Save to apply it.' };
      void closePresets();
    } else if (applyAtom(field, value, step.value === 2 ? 'companion' : 'protagonist')) {
      void closePresets();
    }
  } catch (error) { reportError(error); }
}
function confirmConflicts(resolutions: Readonly<Record<string, 'keep' | 'replace'>>) {
  if (resolveConflicts(resolutions) && presetPage.value) void closePresets();
}
function escapePresets(event: KeyboardEvent) {
  if (presetPage.value && !conflict.value && !saveDialog.value && !event.defaultPrevented) {
    event.preventDefault();
    void closePresets();
  }
}
function randomChange(next: OpeningDraft, rolled: boolean) {
  if (!canEdit.value) return;
  if (rolled) history.value = [];
  draft.value = next; flush();
  status.value = { key: rolled ? 'Roll completed. Used rolls cannot be refunded.' : 'Original fortune selection updated.' };
}
function replaceItem(kind: 'techniques' | 'fortunes', index: number, item: Technique | Fortune) {
  edit((next) => { next.protagonist[kind][index] = item; }, true);
  status.value = { key: 'Setting saved. You can undo this change.' };
}
function removeItem(kind: 'techniques' | 'fortunes', index: number) { edit((next) => { next.protagonist[kind].splice(index, 1); }, true); status.value = { key: 'Setting deleted. You can undo this change.' }; }
function removeCompanion(index: number) { edit((next) => { next.companions.splice(index, 1); }, true); selectedCompanion.value = draft.value.companions.length ? Math.min(index, draft.value.companions.length - 1) : undefined; status.value = { key: 'Companion deleted. You can undo this change.' }; }
function switchOpening(kind: 'fixed' | 'generated') {
  if (kind === draft.value.opening.kind) return;
  edit((next) => { const text = next.opening.kind === 'fixed' ? next.opening.text : next.opening.scene; next.opening = kind === 'fixed' ? { kind, text } : { kind, scene: text }; }, true);
  status.value = { key: 'Opening type changed. Text is preserved and the change can be undone.' };
}
</script>

<template>
  <div
    class="cc-root"
    @keydown.esc="escapePresets"
  >
    <label class="cc-language">
      <span>{{ ccText('Language') }}</span>
      <select
        class="cc-language__select"
        :value="creatorLocale"
        :aria-label="ccText('Language')"
        @change="changeCreatorLocale(($event.target as HTMLSelectElement).value === 'zh' ? 'zh' : 'en')"
      >
        <option value="en">English</option>
        <option value="zh">{{ ccText('Chinese (Simplified)') }}</option>
      </select>
    </label>
    <header
      class="cc-header"
      :class="{ 'cc-header--preset': presetPage }"
    >
      <div
        v-if="presetPage"
        class="cc-header__page"
      >
        <button
          type="button"
          class="cc-icon-button"
          :aria-label="ccText('Return to editor')"
          :title="ccText('Return to editor')"
          @click="closePresets"
        >
          <CcIcon name="back" />
        </button>
        <h1
          :id="presetTitleId"
          ref="presetHeading"
          class="cc-header__title"
          :title="presetTitle"
          tabindex="-1"
        >
          {{ presetTitle }}
        </h1>
      </div>
      <a
        v-else
        class="cc-brand"
        href="#"
        :aria-label="ccText('Reshape Your Fate, return to character and mode')"
        @click.prevent="goToStep(0)"
      >{{ ccText('Reshape Your Fate') }}</a>
      <div class="cc-header__actions">
        <HelpHint
          v-if="presetPage"
          :label="presetTitle"
          align="end"
        >
          {{ presetPage.kind === 'gallery' ? ccText('Complete openings replace all current settings. Partial combinations apply only included fields. Changes apply immediately and can be undone.') : ccText('Use fills the corresponding field. Techniques, fortunes, and companions are added to their lists. Changes apply immediately and can be undone.') }}
        </HelpHint>
        <span
          v-else
          class="cc-header__status"
        >v{{ formatCardCoreVersionLabel(version) }}</span>
        <PresetButton
          v-show="!presetPage"
          :label="ccText('Workshop presets')"
          @click="openPresets({ kind: 'gallery' })"
        />
        <button
          type="button"
          :class="presetPage ? 'cc-icon-button' : 'cc-text-button'"
          :aria-label="ccText('Save and import')"
          :title="ccText('Save and import')"
          @click="openSaveDialog"
        >
          <CcIcon name="save" /><span v-if="!presetPage">{{ ccText('Save') }}</span>
        </button>
      </div>
    </header>
    <div
      ref="content"
      class="cc-content"
      :class="{ 'cc-content--access': accessVisible }"
    >
      <div
        v-if="!host.target && !host.initialError"
        class="cc-global-note"
      >
        {{ ccText('No target chat was detected. You can edit and export, but cannot save or start the game. Open the creator in the character card’s initial chat.') }}
      </div>
      <div
        v-if="targetChanged"
        class="cc-global-note"
        role="alert"
      >
        {{ ccText('The target chat changed. This draft can no longer be saved or submitted. Reopen the creator in the new chat.') }}
      </div>
      <div
        v-if="externalChange"
        class="cc-global-note"
        role="status"
      >
        <p>{{ ccText('Another window updated this chat’s draft. Your current edits are preserved. Export them before reloading if you want to keep them.') }}</p>
        <button
          type="button"
          class="cc-button"
          @click="reloadDraft"
        >
          {{ ccText('Reload draft') }}
        </button>
      </div>
      <div
        v-if="globalError"
        class="cc-global-note"
        role="status"
      >
        <p>{{ ccText(globalError.key, globalError.params) }}</p>
        <FailureDetails
          v-if="isCreatorFailure(globalError)"
          :failure="globalError"
        />
        <button
          v-if="((blockingError && host.target) || needsDraftReload(globalError)) && !externalChange"
          type="button"
          class="cc-button"
          @click="reloadDraft"
        >
          {{ ccText('Reload draft') }}
        </button>
        <button
          type="button"
          class="cc-text-button"
          :aria-label="ccText('Save and import')"
          :title="ccText('Save and import')"
          @click="openSaveDialog"
        >
          {{ ccText('Save and import') }}
        </button>
      </div>
      <section
        v-if="showPendingBanner"
        class="cc-pending"
        aria-labelledby="cc-pending-heading"
      >
        <h2 id="cc-pending-heading">
          {{ ccText('The previous opening is incomplete') }}
        </h2>
        <p v-if="activeAction !== 'resume' && activeAction !== 'retry' && recoveryAction === 'generate' && !(isCreatorFailure(status) && status.outcome === 'opening-awaiting-generation')">
          {{ ccText('Floor zero is saved. You can generate the first turn again.') }}
        </p>
        <p v-else-if="pending?.layout === 'two-message' && pending.values.opening.kind === 'generated' && pending.firstText !== null">
          {{ ccText('The first turn is ready. Continue to use the same text.') }}
        </p>
        <div
          v-if="showPendingStatus && status"
          class="cc-pending__status"
          role="status"
          aria-live="polite"
        >
          <p>{{ ccText(status.key, status.params) }}</p>
          <FailureDetails
            v-if="!busy && isCreatorFailure(status)"
            :failure="status"
          />
        </div>
        <div class="cc-editor-actions">
          <button
            type="button"
            class="cc-button cc-button--primary"
            :disabled="!canRun"
            @click="run('resume')"
          >
            {{ resumeLabel }}
          </button>
          <button
            v-if="recoveryAction === 'replace-worldbook' || activeAction === 'retry'"
            type="button"
            class="cc-button cc-button--quiet"
            :disabled="!canRun"
            @click="run('retry')"
          >
            {{ ccText(activeAction === 'retry' ? 'Retrying with another worldbook…' : 'Retry with another worldbook') }}
          </button>
          <button
            v-if="busy && canCancel"
            type="button"
            class="cc-button cc-button--quiet"
            @click="cancel"
          >
            {{ ccText('Stop') }}
          </button>
        </div>
      </section>
      <main
        v-show="presetPage"
        class="cc-preset-page"
        :class="{ 'cc-preset-page--access': accessVisible }"
        :aria-labelledby="presetTitleId"
      >
        <div
          v-show="accessVisible"
          class="cc-access"
        >
          <div class="cc-section-heading">
            <h2>{{ ccText('Workshop access verification') }}</h2>
            <button
              ref="accessClose"
              type="button"
              class="cc-icon-button"
              :aria-label="ccText('Return to presets')"
              @click="closeAccess"
            >
              <CcIcon name="close" />
            </button>
          </div>
          <div
            ref="accessContainer"
            class="cc-access__frame"
          />
        </div>
        <div v-show="!accessVisible">
          <PresetGallery
            v-if="presetPage?.kind === 'gallery'"
            :state="directory"
            :disabled="!canEdit"
            :source-url="sourceUrl"
            @select="selectPreset"
            @refresh="refreshDirectory"
            @access="showAccess"
          />
          <AtomicPicker
            v-else-if="presetPage?.kind === 'atomic'"
            :state="directory"
            :step="step"
            :mode="draft.mode"
            :field="presetPage.field"
            :target-name="presetPage.apply ? ccText('Companion being edited') : selectedCompanion === undefined ? undefined : draft.companions[selectedCompanion]?.name"
            :disabled="!canEdit"
            :source-url="sourceUrl"
            @select="selectAtom"
            @refresh="refreshDirectory"
            @access="showAccess"
          />
        </div>
      </main>
      <div
        v-show="!presetPage"
        class="cc-workspace"
      >
        <nav
          ref="stepNavigation"
          class="cc-steps"
          :aria-label="ccText('Opening setup steps')"
        >
          <button
            v-for="(item, index) in steps"
            :key="item.title"
            type="button"
            :aria-label="`0${index + 1} ${item.title}`"
            :aria-current="step === index ? 'step' : undefined"
            :class="{ 'cc-steps__visited': index < step }"
            @click="goToStep(index)"
          >
            <span class="cc-steps__number">0{{ index + 1 }}</span>
            <span>{{ item.shortTitle }}</span>
          </button>
        </nav>
        <main
          class="cc-editor"
        >
          <div class="cc-editor__heading">
            <div class="cc-editor__title-row">
              <h1
                ref="editorHeading"
                tabindex="-1"
              >
                {{ steps[step]!.title }}
              </h1>
              <PresetButton
                v-if="step === 0"
                :disabled="!canEdit"
                :label="ccText('Character profile presets')"
                @click="openField('protagonist')"
              />
            </div>
          </div>
          <ProtagonistForm
            v-if="step === 0"
            :draft="draft"
            :version="version"
            :disabled="!canEdit"
            @mode="changeMode"
            @field="openField"
            @input="(key, value) => edit((next) => { next.protagonist[key] = value; })"
            @random="randomChange"
            @error="reportError"
          />
          <TrainingStep
            v-else-if="step === 1"
            :draft="draft"
            :version="version"
            :disabled="!canEdit"
            @add="(kind, item) => applyAtom(`protagonist.${kind}`, item)"
            @replace="replaceItem"
            @remove="removeItem"
            @field="openField"
            @random="randomChange"
            @error="reportError"
          />
          <CompanionsStep
            v-else-if="step === 2"
            :draft="draft"
            :selected="selectedCompanion"
            :disabled="!canEdit"
            @select="selectedCompanion = $event"
            @add="applyAtom('companions', $event, 'companion')"
            @update="applyAtom('companion', $event, 'companion')"
            @remove="removeCompanion"
            @field="openField"
          />
          <template v-else-if="step === 3">
            <div class="cc-opening-kind">
              <div
                class="cc-segmented"
                role="group"
                :aria-label="ccText('Opening type')"
              >
                <button
                  type="button"
                  :aria-pressed="draft.opening.kind === 'generated'"
                  :disabled="!canEdit"
                  @click="switchOpening('generated')"
                >
                  {{ ccText('Generated opening') }}
                </button>
                <button
                  type="button"
                  :aria-pressed="draft.opening.kind === 'fixed'"
                  :disabled="!canEdit"
                  @click="switchOpening('fixed')"
                >
                  {{ ccText('Fixed opening') }}
                </button>
              </div>
              <HelpHint
                :label="ccText('Opening type')"
                align="end"
              >
                {{ ccText('Generated opening: describe the scene to combine it with character settings. Leave it empty to use character settings alone. Fixed opening: use the supplied text unchanged as the first turn, treated as plain text.') }}
              </HelpHint>
            </div>
            <PresetField
              v-slot="{ id }"
              :label="draft.opening.kind === 'generated' ? ccText('Opening scene') : ccText('First turn text')"
              :disabled="!canEdit"
              @preset="openField('opening')"
            >
              <textarea
                :id="id"
                :value="draft.opening.kind === 'fixed' ? draft.opening.text : draft.opening.scene"
                :maxlength="OPENING_TEXT_MAX_LENGTH"
                rows="12"
                :disabled="!canEdit"
                @input="edit((next) => { const text = ($event.target as HTMLTextAreaElement).value; next.opening = next.opening.kind === 'fixed' ? { kind: 'fixed', text } : { kind: 'generated', scene: text }; })"
              />
              <small>{{ draft.opening.kind === 'fixed' ? draft.opening.text.length : draft.opening.scene.length }} / {{ OPENING_TEXT_MAX_LENGTH }}</small>
            </PresetField>
          </template>
          <OpeningOverview
            v-else
            :draft="draft"
            :issues="issues"
            :disabled="!canEdit"
            :can-start="canRun && Boolean(host.target) && !pending"
            :pending="Boolean(pending)"
            @edit="goToStep"
          />
        </main>
      </div>
      <div
        v-if="feedbackStatus || skipped.length"
        class="cc-feedback"
        aria-live="polite"
        aria-atomic="true"
      >
        <p v-if="feedbackStatus">
          {{ ccText(feedbackStatus.key, feedbackStatus.params) }}
        </p>
        <FailureDetails
          v-if="isCreatorFailure(feedbackStatus)"
          :failure="feedbackStatus"
        />
        <ul v-if="skipped.length">
          <li
            v-for="(item, index) in skipped"
            :key="index"
          >
            {{ ccText(item.code) }}
          </li>
        </ul>
        <button
          v-if="history.length && canEdit"
          type="button"
          class="cc-text-button"
          @click="undo"
        >
          <CcIcon name="undo" />{{ ccText('Undo') }}
        </button>
      </div>
    </div>
    <footer class="cc-footer">
      <div class="cc-save-status">
        <span aria-hidden="true">{{ saved ? '✓' : '◇' }}</span>
        <span role="status">{{ starting ? ccText(status?.key ?? 'Starting story…', status?.params) : saveLabel }}</span>
        <button
          v-if="busy && canCancel && !showPendingBanner"
          type="button"
          class="cc-button cc-button--quiet"
          @click="cancel"
        >
          {{ ccText('Stop') }}
        </button>
      </div>
      <div
        v-if="!presetPage"
        class="cc-footer__navigation"
      >
        <button
          v-if="step > 0"
          type="button"
          class="cc-text-button"
          @click="goToStep(step - 1)"
        >
          <CcIcon name="back" />{{ ccText('Previous') }}
        </button>
        <span class="cc-footer__progress">0{{ step + 1 }} / 05</span>
        <button
          v-if="step < 4 && !starting"
          type="button"
          class="cc-button cc-button--primary"
          :aria-label="`${ccText('Next: ')}${steps[step + 1]!.title}`"
          @click="goToStep(step + 1)"
        >
          {{ ccText('Next') }} <CcIcon name="forward" />
        </button>
        <button
          v-else
          type="button"
          class="cc-button cc-button--primary"
          :disabled="!canRun || !host.target || Boolean(pending)"
          @click="run('start')"
        >
          {{ ccText(starting ? 'Starting story…' : 'Start game') }} <CcIcon name="forward" />
        </button>
      </div>
    </footer>
    <ConflictDialog
      v-if="conflict"
      :conflicts="conflict.result.conflicts"
      @cancel="conflict = null"
      @confirm="confirmConflicts"
    />
    <SaveDialog
      v-if="saveDialog"
      :draft="draft"
      :host="host"
      :disabled="!canEdit"
      :has-error="Boolean(blockingError || saveError)"
      @close="saveDialog = false"
      @select="applyPreset"
      @reset="reset"
      @save="flush"
    />
  </div>
</template>
