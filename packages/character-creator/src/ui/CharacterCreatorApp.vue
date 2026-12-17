<script setup lang="ts">
import { ccText, creatorLocale, connectCreatorLocale } from '../i18n';
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, useId, watch } from 'vue';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import { type Fortune, type Technique } from '@daoyuan/domain/opening/contracts';
import { openingModeRules } from '@daoyuan/rules/opening';
import type { OpeningDraft } from '@daoyuan/domain/opening/draft';
import { DEFAULT_OPENING_CORE_VERSION, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { workshopExactReleasePagePath } from '@daoyuan/content/workshop-identity';
import { LAST_STEP, useCharacterCreator, type CharacterCreatorOptions } from '../composables/use-character-creator';
import AtomicPicker from './AtomicPicker.vue';
import CcIcon from './CcIcon.vue';
import CompanionsStep from './CompanionsStep.vue';
import ConflictDialog from './ConflictDialog.vue';
import HelpHint from './HelpHint.vue';
import MoreMenu from './MoreMenu.vue';
import OpeningStep from './OpeningStep.vue';
import OverviewPanel from './OverviewPanel.vue';
import PresetGallery from './PresetGallery.vue';
import ProtagonistForm from './ProtagonistForm.vue';
import SaveDialog, { type DraftBackup } from './SaveDialog.vue';
import TrainingStep from './TrainingStep.vue';
import { steps, presetTitleFor } from './fields';
import { openingStepStates } from './step-states';
import { presetPageOpenKey } from './dialog-context';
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
// An open item editor steps aside while a preset page fills one of its fields.
provide(presetPageOpenKey, computed(() => presetPage.value !== null));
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
// What the stored draft, and so its backup, holds next to the edits on this page.
const DEFINITE_NON_WRITES = new Set(['storage.quota', 'storage.unavailable', 'storage.conflict']);
const draftBackup = computed<DraftBackup>(() => {
  const failure = saveError.value;
  if (blockingError.value || !isCreatorFailure(failure) || failure.operation !== 'save-draft'
    || failure.reason === 'storage.corrupt' || failure.reason === 'storage.future') return 'original';
  return DEFINITE_NON_WRITES.has(failure.reason) ? 'earlier' : 'uncertain';
});
const starting = computed(() => activeAction.value === 'start');
const startProgress = computed(() => starting.value ? ccText(status.value?.key ?? 'Starting story…', status.value?.params) : null);
const showPendingBanner = computed(() => Boolean(pending.value) && !starting.value);
const showPendingStatus = computed(() => showPendingBanner.value && status.value !== globalError.value && (busy.value || isCreatorFailure(status.value)));
const feedbackStatus = computed(() => starting.value || showPendingStatus.value || status.value === globalError.value ? null : status.value);
const resumeLabel = computed(() => {
  if (activeAction.value === 'resume') {
    if (recoveryAction.value === 'clean-up') return ccText('Cleaning up the recovery record…');
    return ccText(recoveryAction.value === 'generate' ? 'Regenerating first turn…' : 'Continuing opening…');
  }
  if (recoveryAction.value === 'clean-up') return ccText('Clean up the recovery record');
  return ccText(recoveryAction.value === 'generate' ? 'Regenerate first turn' : 'Continue opening');
});
const accessVisible = computed(() => accessExpanded.value && directory.value.status === 'access-required');
let accessTrigger: HTMLElement | null = null;
const editorHeading = ref<HTMLElement>();
const pendingStatus = ref<HTMLElement>();
const feedback = ref<HTMLElement>();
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
// The overview sits beside the form when the frame is wide enough, otherwise it is a sheet opened from the dock.
const WIDE_LAYOUT_MIN_WIDTH = 800;
const root = ref<HTMLElement>();
const wide = ref(typeof ResizeObserver === 'undefined');
const overviewOpen = ref(false);
const overviewTrigger = ref<HTMLButtonElement>();
// The open sheet is modal: the editor, top bar and dock behind it take no focus, input or pointer events.
const overviewSheet = computed(() => !wide.value && overviewOpen.value && !presetPage.value);
let resizeObserver: ResizeObserver | undefined;
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !root.value) return;
  resizeObserver = new ResizeObserver(([entry]) => { if (entry) wide.value = entry.contentRect.width >= WIDE_LAYOUT_MIN_WIDTH; });
  resizeObserver.observe(root.value);
});
onBeforeUnmount(() => resizeObserver?.disconnect());
watch(wide, (value) => { if (value) overviewOpen.value = false; });
const stepStates = computed(() => openingStepStates(draft.value, issues.value));
const openIssues = computed(() => stepStates.value.filter((state) => state === 'issue').length);
const doneSteps = computed(() => stepStates.value.filter((state) => state === 'done').length);
const startDisabled = computed(() => !canRun.value || !host.target || Boolean(pending.value) || issues.value.length > 0);
// Plain confirmations go to the top bar's status; failures and skipped fields keep their detailed block.
const statusMessage = computed(() => feedbackStatus.value && !isCreatorFailure(feedbackStatus.value) ? ccText(feedbackStatus.value.key, feedbackStatus.value.params) : null);
const stepPreset = computed(() => step.value === 0 ? { field: 'protagonist' as const, label: ccText('Character profile presets'), short: ccText('Character presets') } : step.value === 2 ? { field: 'companions' as const, label: ccText('Companion presets'), short: ccText('Companion presets') } : null);
async function closeOverview() {
  overviewOpen.value = false;
  await nextTick();
  overviewTrigger.value?.focus({ preventScroll: true });
}
// A tap on the inert page behind the sheet moves focus to the document; Escape still closes the sheet.
function escapeOverview(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  void closeOverview();
}
watch(overviewSheet, (open, _, onCleanup) => {
  if (!open) return;
  document.addEventListener('keydown', escapeOverview);
  onCleanup(() => document.removeEventListener('keydown', escapeOverview));
});
// Keep the sheet's actions in place until Start settles, then reveal its result.
async function startFromOverview() {
  const fromSheet = overviewSheet.value;
  await run('start');
  if (!fromSheet || !overviewSheet.value) return;
  await closeOverview();
  if (isCreatorFailure(status.value)) (pendingStatus.value ?? feedback.value)?.focus();
}
function requestStart(event: MouseEvent) { if (event.detail > 1) return; void run('start'); }
function requestStop(event: MouseEvent) { if (event.detail > 1) return; cancel(); }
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
  // The full-height verification pane follows any draft or recovery notices.
  if (content.value) content.value.scrollTop = content.value.scrollHeight;
  accessClose.value?.focus({ preventScroll: true });
}
async function closeAccess() {
  accessExpanded.value = false;
  await nextTick();
  (accessTrigger?.isConnected ? accessTrigger : presetHeading.value)?.focus();
}
async function goToStep(index: number, problemField?: string) {
  step.value = index; presetPage.value = null; accessExpanded.value = false; overviewOpen.value = false;
  await nextTick();
  const fieldId = problemField?.startsWith('protagonist.') ? `cc-${problemField.slice('protagonist.'.length)}`
    : problemField === 'opening' || problemField?.startsWith('opening.') ? 'cc-opening-text' : undefined;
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
  overviewOpen.value = false;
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
function randomChange(next: OpeningDraft, rolled: boolean, picked?: { name: string; selected: boolean }) {
  if (!canEdit.value) return;
  const previous = draft.value;
  if (rolled) history.value = [];
  draft.value = next; flush();
  if (previous.protagonist.spiritRoot !== next.protagonist.spiritRoot || (!rolled && previous.random.spiritRootResult !== next.random.spiritRootResult)) {
    status.value = { key: 'Spirit root updated.' };
  } else if (!rolled) status.value = picked ? { key: picked.selected ? 'Selected {name}' : 'Removed {name}', params: { name: picked.name } } : { key: 'Original fortune selection updated.' };
  else {
    const rules = openingModeRules(next.mode, version);
    const rootRolled = next.random.spiritRootRolls > previous.random.spiritRootRolls;
    const left = rootRolled ? rules.spiritRootRolls - next.random.spiritRootRolls : rules.fortuneRolls === null ? null : rules.fortuneRolls - next.random.fortuneRolls;
    status.value = rootRolled
      ? { key: 'Rolled {result}. {left} rolls left.', params: { result: next.random.spiritRootResult ?? '', left: left ?? 0 } }
      : left === null ? { key: 'Fortunes rerolled. Used rolls cannot be refunded.' } : { key: 'Fortunes rerolled. {left} rolls left.', params: { left } };
  }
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
    ref="root"
    class="cc-root"
    :class="{ 'cc-root--wide': wide }"
    @keydown.esc="escapePresets"
  >
    <header
      class="cc-header"
      :class="{ 'cc-header--preset': presetPage }"
      :inert="overviewSheet"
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
      <template v-else>
        <a
          class="cc-brand"
          href="#"
          :aria-label="ccText('Reshape Your Fate, return to character and mode')"
          @click.prevent="goToStep(0)"
        >{{ ccText('Reshape Your Fate') }}</a>
        <span class="cc-badge cc-header__version">v{{ formatCardCoreVersionLabel(version) }}</span>
      </template>
      <span class="cc-spacer" />
      <HelpHint
        v-if="presetPage"
        :label="presetTitle"
        align="end"
      >
        {{ presetPage.kind === 'gallery' ? ccText('Complete openings replace all current settings. Partial combinations apply only included fields. Changes apply immediately and can be undone.') : ccText('Use fills the corresponding field. Techniques, fortunes, and companions are added to their lists. Changes apply immediately and can be undone.') }}
      </HelpHint>
      <span
        v-else
        class="cc-status"
        :class="{ 'cc-status--message': statusMessage }"
        :title="saveLabel"
      >
        <CcIcon
          v-if="statusMessage"
          name="check"
        />
        <span
          v-else
          class="cc-status__dot"
          :class="{ 'cc-status__dot--warning': saveError || blockingError || targetChanged || externalChange }"
          aria-hidden="true"
        />
        <span
          class="cc-status__text"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >{{ startProgress ?? statusMessage ?? saveLabel }}</span>
        <button
          type="button"
          class="cc-icon-button cc-icon-button--xs"
          :aria-label="ccText('Undo')"
          :title="ccText('Undo')"
          :disabled="!history.length || !canEdit"
          @click="undo"
        >
          <CcIcon name="undo" />
        </button>
      </span>
      <span
        v-if="!presetPage"
        class="cc-header__rule"
        aria-hidden="true"
      />
      <button
        v-show="!presetPage"
        type="button"
        class="cc-button cc-button--outline cc-button--sm cc-header__presets"
        :aria-label="ccText('Workshop presets')"
        :title="ccText('Workshop presets')"
        @click="openPresets({ kind: 'gallery' })"
      >
        <CcIcon name="library" /><span class="cc-header__label">{{ ccText('Workshop presets') }}</span>
      </button>
      <button
        type="button"
        :class="presetPage ? 'cc-icon-button' : 'cc-button cc-button--ghost cc-button--sm cc-header__save'"
        :aria-label="ccText('Save and import')"
        :title="ccText('Save and import')"
        @click="openSaveDialog"
      >
        <CcIcon name="save" /><span
          v-if="!presetPage"
          class="cc-header__label"
        >{{ ccText('Save and import') }}</span>
      </button>
      <MoreMenu v-if="!presetPage" />
    </header>
    <div class="cc-body">
      <div
        ref="content"
        class="cc-content"
        :inert="overviewSheet"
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
            class="cc-button cc-button--outline cc-button--sm"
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
          <div class="cc-global-note__actions">
            <button
              v-if="((blockingError && host.target) || needsDraftReload(globalError)) && !externalChange"
              type="button"
              class="cc-button cc-button--outline cc-button--sm"
              @click="reloadDraft"
            >
              {{ ccText('Reload draft') }}
            </button>
            <button
              type="button"
              class="cc-button cc-button--ghost cc-button--sm"
              :aria-label="ccText('Save and import')"
              :title="ccText('Save and import')"
              @click="openSaveDialog"
            >
              {{ ccText('Save and import') }}
            </button>
          </div>
        </div>
        <section
          v-if="showPendingBanner"
          class="cc-pending"
          aria-labelledby="cc-pending-heading"
        >
          <h2 id="cc-pending-heading">
            {{ ccText(recoveryAction === 'clean-up' ? 'The opening was saved' : 'The previous opening is incomplete') }}
          </h2>
          <p v-if="recoveryAction === 'clean-up'">
            {{ ccText('This browser kept the opening’s local recovery record. Cleaning it up does not change the chat.') }}
          </p>
          <p v-else-if="activeAction !== 'resume' && activeAction !== 'retry' && recoveryAction === 'generate' && !(isCreatorFailure(status) && status.outcome === 'opening-awaiting-generation')">
            {{ ccText('Floor zero is saved. You can generate the first turn again.') }}
          </p>
          <p v-else-if="pending?.layout === 'two-message' && pending.values.opening.kind === 'generated' && pending.firstText !== null">
            {{ ccText('The first turn is ready. Continue to use the same text.') }}
          </p>
          <div
            v-if="showPendingStatus && status"
            ref="pendingStatus"
            class="cc-pending__status"
            role="status"
            aria-live="polite"
            tabindex="-1"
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
              class="cc-button cc-button--outline"
              :disabled="!canRun"
              @click="run('retry')"
            >
              {{ ccText(activeAction === 'retry' ? 'Retrying with another worldbook…' : 'Retry with another worldbook') }}
            </button>
            <button
              v-if="busy && canCancel"
              type="button"
              class="cc-button cc-button--outline"
              @click="requestStop"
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
            <div class="c-segmented c-segmented--fill">
              <button
                v-for="(item, index) in steps"
                :key="item.title"
                type="button"
                class="c-segmented__item"
                :aria-label="`0${index + 1} ${item.title}`"
                :aria-current="step === index ? 'step' : undefined"
                @click="goToStep(index)"
              >
                <span class="cc-steps__number">0{{ index + 1 }}</span>
                <span class="cc-steps__title">{{ item.title }}</span>
                <span class="cc-steps__short">{{ item.shortTitle }}</span>
                <span
                  v-if="stepStates[index] === 'issue'"
                  class="cc-steps__issue"
                  aria-hidden="true"
                />
                <CcIcon
                  v-else-if="stepStates[index] === 'done' && step !== index"
                  class="cc-steps__done"
                  name="check"
                />
              </button>
            </div>
          </nav>
          <main class="cc-editor">
            <div class="cc-editor__heading">
              <h1
                ref="editorHeading"
                tabindex="-1"
              >
                {{ steps[step]!.title }}
              </h1>
              <p class="cc-editor__lede">
                {{ steps[step]!.lede }}
              </p>
              <button
                v-if="stepPreset"
                type="button"
                class="cc-button cc-button--ghost cc-button--sm"
                :aria-label="stepPreset.label"
                :title="stepPreset.label"
                :disabled="!canEdit"
                @click="openField(stepPreset.field)"
              >
                <CcIcon name="library" /><span class="cc-header__label">{{ stepPreset.short }}</span>
              </button>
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
              @mode="changeMode"
            />
            <OpeningStep
              v-else
              :draft="draft"
              :disabled="!canEdit"
              @kind="switchOpening"
              @text="(text) => edit((next) => { next.opening = next.opening.kind === 'fixed' ? { kind: 'fixed', text } : { kind: 'generated', scene: text }; })"
              @preset="openField('opening')"
            />
          </main>
          <div
            v-if="isCreatorFailure(feedbackStatus) || skipped.length"
            ref="feedback"
            class="cc-feedback"
            aria-live="polite"
            aria-atomic="true"
            tabindex="-1"
          >
            <p v-if="isCreatorFailure(feedbackStatus)">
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
          </div>
        </div>
      </div>
      <div
        v-if="overviewSheet"
        class="cc-scrim"
        aria-hidden="true"
        @click="closeOverview"
      />
      <OverviewPanel
        v-if="!presetPage && (wide || overviewOpen)"
        :version="version"
        :draft="draft"
        :issues="issues"
        :states="stepStates"
        :step="step"
        :sheet="!wide"
        :start-disabled="startDisabled"
        :starting="starting"
        :disabled="!canEdit"
        :pending="showPendingBanner"
        :progress="overviewSheet ? startProgress : null"
        :can-stop="busy && canCancel && !showPendingBanner"
        @edit="goToStep"
        @start="startFromOverview"
        @stop="cancel"
        @close="closeOverview"
      />
    </div>
    <div
      v-if="!wide && !presetPage"
      class="cc-dock"
      :inert="overviewSheet"
    >
      <button
        v-if="busy && canCancel && !showPendingBanner && !overviewOpen"
        type="button"
        class="cc-button cc-button--outline cc-button--block"
        @click="requestStop"
      >
        {{ ccText('Stop') }}
      </button>
      <div class="cc-dock__row">
        <button
          ref="overviewTrigger"
          type="button"
          class="cc-dock__summary"
          :aria-label="ccText('Open opening overview')"
          :aria-expanded="overviewOpen"
          @click="overviewOpen = true"
        >
          <span class="cc-dock__name">{{ draft.protagonist.name.trim() || ccText('Name not entered') }}</span>
          <span
            class="cc-dock__map"
            aria-hidden="true"
          ><span
            v-for="(state, index) in stepStates"
            :key="index"
            class="cc-overview__bar"
            :class="`cc-overview__bar--${state === 'issue' ? 'issue' : step === index ? 'current' : state}`"
          /></span>
          <span
            class="cc-dock__state"
            :class="{ 'cc-dock__state--issue': openIssues }"
          >{{ openIssues ? ccText('{count} items to finish', { count: issues.length }) : ccText('{done} / {total} ready', { done: doneSteps, total: steps.length }) }}</span>
          <CcIcon name="up" />
        </button>
        <button
          v-if="step < LAST_STEP && !starting"
          type="button"
          class="cc-button cc-button--primary"
          :aria-label="`${ccText('Next: ')}${steps[step + 1]!.title}`"
          @click="goToStep(step + 1)"
        >
          {{ ccText('Next') }}<CcIcon name="forward" />
        </button>
        <button
          v-else
          type="button"
          class="cc-button cc-button--primary"
          :disabled="startDisabled"
          @click="requestStart"
        >
          {{ ccText(starting ? 'Starting story…' : 'Start game') }}<CcIcon name="forward" />
        </button>
      </div>
    </div>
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
      :draft-backup="draftBackup"
      @close="saveDialog = false"
      @select="applyPreset"
      @reset="reset"
      @save="flush"
    />
  </div>
</template>
