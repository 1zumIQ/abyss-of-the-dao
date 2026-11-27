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
import type { CharacterCreatorHost, OpeningRecoveryAction } from '../host/character-creator-host';
import type { OpeningDirectoryClient } from '../directory/client';
import { creatorFailureOf, draftSaveOutcome, isCreatorFailure, type CreatorFailure, type CreatorFailureOutcome, type CreatorFeedback, type CreatorOperation } from '../diagnostics';

export type CharacterCreatorOptions = { host: CharacterCreatorHost; directoryClient: OpeningDirectoryClient; workshopOrigin: string };
type Proposal = (resolutions?: OpeningApplyOptions['resolutions']) => OpeningApplyResult;
type ChangeLabel = 'Opening loaded' | 'Combination applied' | 'Preset content selected' | 'Mode changed';

export function useCharacterCreator(options: CharacterCreatorOptions) {
  const { host, directoryClient } = options;
  const draft = shallowRef<OpeningDraft>(host.initialDraft?.values ?? createOpeningDraft());
  const step = ref(host.initialDraft?.step ?? 0);
  const selectedCompanion = ref<number | undefined>(draft.value.companions.length ? 0 : undefined);
  const directory = shallowRef(directoryClient.getSnapshot());
  const saved = ref(Boolean(host.initialDraft));
  const saveError = ref<CreatorFeedback | null>(host.initialSaveError ?? host.initialError);
  const blockingError = ref<CreatorFeedback | null>(host.initialError);
  const status = ref<CreatorFeedback | null>(null);
  const busy = ref(false);
  const pending = shallowRef(host.pending());
  const recoveryAction = ref<OpeningRecoveryAction>('continue');
  watch(pending, async (record, _, onCleanup) => {
    recoveryAction.value = 'continue';
    if (!record) return;
    if (isCreatorFailure(status.value) && status.value.outcome === 'opening-awaiting-generation') {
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
    } catch { /* Continue can retry the read. */ }
  }, { immediate: true });
  const targetChanged = ref(false);
  const externalChange = ref(false);
  const canRun = computed(() => !busy.value && !targetChanged.value && !blockingError.value && !externalChange.value);
  const history = shallowRef<OpeningDraft[]>([]);
  const conflict = shallowRef<{ result: OpeningApplyResult; propose: Proposal; label: ChangeLabel } | null>(null);
  const skipped = shallowRef<OpeningApplyResult['skipped']>([]);
  const issues = computed(() => [
    ...validateOpeningStart(draft.value),
    ...validateOpeningRandomState(host.target?.coreVersion ?? DEFAULT_OPENING_CORE_VERSION, draft.value),
  ]);
  const canEdit = computed(() => !busy.value && !pending.value && !targetChanged.value);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const subject = () => ({ coreVersion: host.target?.coreVersion, step: step.value });
  function failure(error: unknown, operation: CreatorOperation, outcome: CreatorFailureOutcome, fallback: Parameters<typeof creatorFailureOf>[1] = 'The operation did not complete. Retry.'): CreatorFailure {
    return creatorFailureOf(error, fallback, { operation, outcome, subject: subject() });
  }
  /** Editing and file failures leave the in-memory draft as it was. */
  function reportError(error: unknown, operation: CreatorOperation = 'edit-draft') { status.value = failure(error, operation, 'draft-unchanged'); }
  function flush() {
    clearTimeout(timer);
    if (!host.target || blockingError.value || externalChange.value || targetChanged.value || pending.value) return;
    try { host.saveDraft(draft.value, step.value); saved.value = true; saveError.value = null; }
    catch (error) { saved.value = false; saveError.value = failure(error, 'save-draft', draftSaveOutcome(error), 'The draft is not saved. Export a backup.'); }
  }
  /** Each explicit change owns one snapshot; ordinary typing and draws do not add history. */
  function rememberChange(previous: OpeningDraft) {
    history.value = [...history.value.slice(-19), structuredClone(previous)];
  }
  function edit(update: (next: OpeningDraft) => void, remember = false) {
    if (!canEdit.value) return;
    const previous = draft.value;
    const next = structuredClone(previous);
    update(next);
    if (remember) rememberChange(previous);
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
  async function run(action: 'start' | 'resume' | 'retry') {
    if (!canRun.value) return;
    if (action === 'start') {
      step.value = 4;
      if (issues.value.length) { status.value = { key: 'Complete the missing details in the overview first.' }; return; }
    }
    flush();
    busy.value = true;
    try {
      if (action === 'start') await host.start(draft.value, step.value);
      else if (action === 'resume') await host.resume();
      else await host.retryWithNewWorldbook();
      pending.value = null;
      status.value = { key: 'Opening completed. You can continue the story.' };
    } catch (error) {
      pending.value = host.pending();
      status.value = failure(error, `${action}-opening`, pending.value ? 'opening-pending' : 'chat-unchanged');
    } finally { busy.value = false; }
  }
  async function reload() {
    if (busy.value || targetChanged.value) return;
    busy.value = true;
    try {
      const restored = await host.reloadDraft();
      if (targetChanged.value) return;
      draft.value = restored?.values ?? createOpeningDraft();
      step.value = restored?.step ?? 0;
      pending.value = host.pending();
      history.value = [];
      externalChange.value = false; blockingError.value = null; saveError.value = null;
      saved.value = Boolean(restored); status.value = { key: 'This chat’s draft was reloaded.' };
    } catch (error) { reportError(error, 'reload-draft'); }
    finally { busy.value = false; }
  }
  function reset() {
    try {
      host.resetDraft();
      blockingError.value = null; saveError.value = null; externalChange.value = false;
      draft.value = createOpeningDraft(); step.value = 0; history.value = []; pending.value = null;
      status.value = { key: 'The current chat draft was reset.' }; flush();
    } catch (error) { reportError(error, 'reset-draft'); }
  }
  watch([draft, step], () => { saved.value = false; clearTimeout(timer); timer = setTimeout(flush, 400); }, { flush: 'sync' });
  const unwatchDirectory = directoryClient.subscribe((state) => { directory.value = state; });
  const unwatchHost = host.subscribe((event) => {
    status.value = event.message;
    if (event.type === 'target-changed') { targetChanged.value = true; clearTimeout(timer); conflict.value = null; }
    if (event.type === 'storage-conflict') { externalChange.value = true; saved.value = false; clearTimeout(timer); }
  });
  onBeforeUnmount(() => { clearTimeout(timer); flush(); unwatchDirectory(); unwatchHost(); });
  return { draft, step, selectedCompanion, directory, saved, saveError, blockingError, status,
    busy, pending, recoveryAction, canRun, targetChanged, externalChange, history, conflict, skipped, issues, canEdit,
    edit, flush, applyPreset, applyAtom, resolveConflicts, changeMode, undo, run, reload, reset, reportError };
}
