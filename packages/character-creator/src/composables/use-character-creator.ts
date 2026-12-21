import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { validateOpeningRandomState } from '@daoyuan/card-data/opening';
import { DEFAULT_OPENING_CORE_VERSION } from '@daoyuan/content/versioning/cards';
import type { Mode, OpeningPresetData } from '@daoyuan/domain/opening/contracts';
import type { AtomicField } from '@daoyuan/domain/opening/directory';
import {
  applyOpeningAtom,
  applyOpeningPreset,
  switchOpeningMode,
  validateOpeningStart,
  type OpeningApplyOptions,
  type OpeningApplyResult,
} from '@daoyuan/rules/opening';
import {
  createOpeningDraft,
  type OpeningDraft,
} from '@daoyuan/domain/opening/draft';
import { systemTimers, type TimerHandle, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import type { CharacterCreatorHost, OpeningRecoveryAction } from '../host/character-creator-host';
import type { OpeningDirectoryClient } from '../directory/client';
import { creatorFailureOf, draftSaveOutcome, isCreatorFailure, readCreatorOperationEnding, type CreatorFailure, type CreatorFailureOutcome, type CreatorFeedback, type CreatorOperation } from '../diagnostics';

export type CharacterCreatorOptions = {
  host: CharacterCreatorHost; directoryClient: OpeningDirectoryClient; workshopOrigin: string;
  /** The autosave debounce's clock; tests pass virtual timers. Defaults to the system's. */
  timers?: TimerPort;
};
type Proposal = (resolutions?: OpeningApplyOptions['resolutions']) => OpeningApplyResult;
/** Index of the last of the four editing steps. */
export const LAST_STEP = 3;
type ChangeLabel = 'Opening loaded' | 'Combination applied' | 'Preset content selected' | 'Mode changed';
type OpeningAction = 'start' | 'resume' | 'retry';

export function useCharacterCreator(options: CharacterCreatorOptions) {
  const { host, directoryClient, timers = systemTimers } = options;
  const draft = shallowRef<OpeningDraft>(host.initialDraft?.values ?? createOpeningDraft());
  // Drafts saved before the overview left the steps may still name step 4.
  const step = ref(Math.min(host.initialDraft?.step ?? 0, LAST_STEP));
  const selectedCompanion = ref<number | undefined>(draft.value.companions.length ? 0 : undefined);
  const directory = shallowRef(directoryClient.getSnapshot());
  const saved = ref(Boolean(host.initialDraft));
  const saving = ref(false);
  const saveError = ref<CreatorFeedback | null>(host.initialSaveError ?? host.initialError);
  const blockingError = ref<CreatorFeedback | null>(host.initialError);
  const status = ref<CreatorFeedback | null>(null);
  // Read through a call: progress events change the status while an action awaits.
  const statusKey = () => status.value?.key;
  const busy = ref(false);
  const activeAction = ref<OpeningAction | null>(null);
  const canCancel = ref(false);
  const pending = shallowRef(host.pending());
  const recoveryAction = ref<OpeningRecoveryAction>('continue');
  watch([pending, busy], async ([record, running], _, onCleanup) => {
    if (running) {
      if (record?.layout === 'two-message' && record.firstText !== null) recoveryAction.value = 'continue';
      return;
    }
    recoveryAction.value = 'continue';
    if (!record) return;
    // A save this frame verified needs no read to say so, even after a draft conflict.
    if (host.savedPending()) { recoveryAction.value = 'clean-up'; return; }
    if (record.firstText === null && isCreatorFailure(status.value) && status.value.outcome === 'opening-awaiting-generation') {
      recoveryAction.value = 'generate';
      return;
    }
    let current = true;
    onCleanup(() => { current = false; });
    // Confirm any more specific action in the background. A failed read
    // leaves Continue available; the action itself rechecks the chat.
    try {
      const action = await host.inspectRecoveryAction();
      if (current) recoveryAction.value = action;
    } catch (error) {
      // A check that is no longer current, or a read the session's end cut
      // short (a chat switch, the page going away), has nothing to report.
      if (!current || readCreatorOperationEnding(error) !== null) return;
      // Continue stays available and rechecks the chat itself; keep the
      // reason in the local console.
      console.warn('[DaoYuan Character Creator] The recovery action could not be confirmed:', error);
    }
  }, { immediate: true });
  const targetChanged = ref(false);
  const externalChange = ref(false);
  const canRun = computed(() => !busy.value && !targetChanged.value && !blockingError.value && !externalChange.value);
  const history = shallowRef<OpeningDraft[]>([]);
  const conflict = shallowRef<{ result: OpeningApplyResult; propose: Proposal; label: ChangeLabel } | null>(null);
  const skipped = shallowRef<OpeningApplyResult['skipped']>([]);
  const issues = computed(() => [
    ...validateOpeningStart(draft.value, host.target?.coreVersion ?? DEFAULT_OPENING_CORE_VERSION),
    ...validateOpeningRandomState(host.target?.coreVersion ?? DEFAULT_OPENING_CORE_VERSION, draft.value),
  ]);
  const canEdit = computed(() => !busy.value && !pending.value && !targetChanged.value);
  const canSaveDraft = computed(() => Boolean(host.target) && canRun.value && !pending.value);
  let timer: TimerHandle | undefined;

  const subject = () => ({ coreVersion: host.target?.coreVersion, step: step.value });
  function failure(error: unknown, operation: CreatorOperation, outcome: CreatorFailureOutcome, fallback: Parameters<typeof creatorFailureOf>[1] = 'The operation did not complete. Retry.'): CreatorFailure {
    return creatorFailureOf(error, fallback, { operation, outcome, subject: subject() });
  }
  /** Editing and file failures leave the in-memory draft as it was. */
  function reportError(error: unknown, operation: CreatorOperation = 'edit-draft') { status.value = failure(error, operation, 'draft-unchanged'); }
  function cancelScheduledSave() {
    if (timer !== undefined) timers.clearTimeout(timer);
    timer = undefined;
    saving.value = false;
  }
  function flush() {
    cancelScheduledSave();
    if (!canSaveDraft.value) return;
    try { host.saveDraft(draft.value, step.value); saved.value = true; saveError.value = null; }
    catch (error) { saved.value = false; saveError.value = failure(error, 'save-draft', draftSaveOutcome(error), 'The draft is not saved. Export a backup.'); }
  }
  /** Each explicit change owns one snapshot; ordinary typing and draws do not add history. */
  function rememberChange(previous: OpeningDraft) {
    rememberSnapshot(structuredClone(previous));
  }
  /** Keeps a draft no edit can reach any more as the snapshot itself. */
  function rememberSnapshot(snapshot: OpeningDraft) {
    history.value = [...history.value.slice(-19), snapshot];
  }
  function edit(update: (next: OpeningDraft) => void, remember = false) {
    if (!canEdit.value) return;
    const previous = draft.value;
    const next = structuredClone(previous);
    update(next);
    // `next` is the clone the update changed; the replaced draft stays as it was.
    if (remember) rememberSnapshot(previous);
    draft.value = next;
    if (remember) flush();
  }
  function commit(result: OpeningApplyResult, label: ChangeLabel) {
    skipped.value = result.skipped;
    if (result.changed) {
      if (result.previous) rememberChange(result.previous);
      draft.value = result.draft;
      selectedCompanion.value = draft.value.companions.length ? Math.min(selectedCompanion.value ?? 0, draft.value.companions.length - 1) : undefined;
      status.value = { key: `${label}. You can undo this change.` };
      flush();
    } else status.value = { key: result.skipped.length ? 'The selected content does not apply to this mode or character. The draft is unchanged.' : 'Current content was kept. No changes were made.' };
    return result.changed || result.skipped.length === 0;
  }
  function propose(proposal: Proposal, label: ChangeLabel) {
    if (!canEdit.value) return;
    try {
      const result = proposal();
      if (result.conflicts.length) conflict.value = { result, propose: proposal, label };
      else return commit(result, label);
    } catch (error) { reportError(error); }
  }
  function applyPreset(preset: OpeningPresetData) {
    const current = draft.value;
    const companionIndex = selectedCompanion.value;
    return propose((resolutions) => applyOpeningPreset(current, preset, { companionIndex, resolutions }), preset.scope === 'complete' ? 'Opening loaded' : 'Combination applied');
  }
  function applyAtom(field: AtomicField, value: unknown, target: 'protagonist' | 'companion' = 'protagonist') {
    const current = draft.value;
    const companionIndex = selectedCompanion.value;
    return propose((resolutions) => applyOpeningAtom(current, field, value, { companionIndex, target, resolutions }), 'Preset content selected');
  }
  function resolveConflicts(resolutions: Readonly<Record<string, 'keep' | 'replace'>>) {
    const active = conflict.value;
    if (!active) return;
    try { const accepted = commit(active.propose(resolutions), active.label); conflict.value = null; return accepted; }
    catch (error) { reportError(error); }
  }
  function changeMode(mode: Mode) {
    if (!canEdit.value) return;
    try { commit(switchOpeningMode(draft.value, mode), 'Mode changed'); }
    catch (error) { reportError(error); }
  }
  function undo() {
    if (!canEdit.value) return;
    const previous = history.value.at(-1);
    if (!previous) return;
    history.value = history.value.slice(0, -1);
    draft.value = previous;
    status.value = { key: 'The last change was undone.' };
    skipped.value = [];
    flush();
  }
  async function run(action: OpeningAction) {
    if (!canRun.value) return;
    if (action === 'start' && issues.value.length) { status.value = { key: 'Complete the missing details in the overview first.' }; return; }
    flush();
    status.value = null;
    activeAction.value = action;
    busy.value = true;
    try {
      if (action === 'start') await host.start(draft.value, step.value);
      else if (action === 'resume') await host.resume();
      else await host.retryWithNewWorldbook();
      pending.value = host.pending();
      // Keep the host's guidance for a saved opening that still needs the player:
      // a chat to refresh, or a local recovery record to clean up.
      const key = statusKey();
      const guidance = key === 'Opening saved. Refresh chat to see the first turn.'
        || key === 'Opening saved. This browser kept its local recovery record. Clean it up below, then refresh the chat.';
      if (!externalChange.value && !targetChanged.value && !guidance) status.value = { key: 'Opening completed. You can continue the story.' };
    } catch (error) {
      pending.value = host.pending();
      if (!externalChange.value && !targetChanged.value) {
        status.value = failure(error, `${action}-opening`, pending.value ? 'opening-pending' : 'chat-unchanged');
      }
    } finally { activeAction.value = null; canCancel.value = false; busy.value = false; }
  }
  async function reload() {
    if (busy.value || targetChanged.value) return;
    cancelScheduledSave();
    busy.value = true;
    try {
      const restored = await host.reloadDraft();
      if (targetChanged.value) return;
      draft.value = restored?.values ?? createOpeningDraft();
      step.value = Math.min(restored?.step ?? 0, LAST_STEP);
      pending.value = host.pending();
      history.value = [];
      externalChange.value = false; blockingError.value = null; saveError.value = host.initialSaveError;
      saved.value = Boolean(restored); status.value = { key: 'This chat’s draft was reloaded.' };
    } catch (error) { reportError(error, 'reload-draft'); }
    finally { busy.value = false; }
  }
  function reset() {
    if (!canEdit.value) return;
    cancelScheduledSave();
    try {
      host.resetDraft();
      blockingError.value = null; saveError.value = null; externalChange.value = false;
      draft.value = createOpeningDraft(); step.value = 0; history.value = []; pending.value = null;
      status.value = { key: 'The current chat draft was reset.' }; flush();
    } catch (error) { reportError(error, 'reset-draft'); }
  }
  watch([draft, step], () => {
    if (!canSaveDraft.value) return;
    saved.value = false; saving.value = true;
    if (timer !== undefined) timers.clearTimeout(timer);
    timer = timers.setTimeout(flush, 400);
  }, { flush: 'sync' });
  const unwatchDirectory = directoryClient.subscribe((state) => { directory.value = state; });
  const unwatchHost = host.subscribe((event) => {
    if (event.type === 'pending-changed') {
      pending.value = host.pending();
      if (pending.value) cancelScheduledSave();
      return;
    }
    if (event.type === 'operation-state') { canCancel.value = event.cancellable; return; }
    if (event.type === 'progress') { status.value = event.message; return; }
    cancelScheduledSave();
    status.value = null;
    if (event.type === 'target-changed') { targetChanged.value = true; conflict.value = null; }
    if (event.type === 'storage-conflict') {
      externalChange.value = true; saved.value = false;
      if (host.initialSaveError) saveError.value = host.initialSaveError;
    }
  });
  onBeforeUnmount(() => { if (saving.value) flush(); unwatchDirectory(); unwatchHost(); });
  return { draft, step, selectedCompanion, directory, saved, saving, saveError, blockingError, status,
    busy, activeAction, canCancel, cancel: () => { host.cancel?.(); }, pending, recoveryAction, canRun, targetChanged, externalChange, history, conflict, skipped, issues, canEdit,
    edit, flush, applyPreset, applyAtom, resolveConflicts, changeMode, undo, run, reload, reset, reportError };
}
