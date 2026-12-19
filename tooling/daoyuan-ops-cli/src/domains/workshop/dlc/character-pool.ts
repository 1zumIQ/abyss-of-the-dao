import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { failed } from '@daoyuan/cli/operation';
import type { OperatorClient } from '@daoyuan/cli/operator';
import {
  buildWorkshopCharacterPoolDlcRelease,
  type WorkshopCharacterPoolDlcRelease,
} from '@daoyuan/card-data/character-pool-dlc';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { step } from '../../../kernel/step';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import {
  createDraftReplacement,
  draftAdditions,
  readDraftEditor,
  readDraftEntries,
  readDraftReplacement,
  readDraftSection,
  readReplacementTargets,
  updateDraftReplacement,
  updateDraftSection,
  type DraftReplacement,
} from '../client';
import { workshopDlcCharacterPoolContract } from '../contract';
import { describeDraft, operatorClient, requireRevision } from '../stages';

/**
 * Aligns an existing official character-pool DLC Draft with the release the
 * card data generates for one exact core version: its direct core dependency,
 * no conflicts, eight Regex replacements and the applicable directory edit.
 * It changes only those; validation, submission and approval stay the
 * ordinary separate steps.
 */
type Release = WorkshopCharacterPoolDlcRelease;
type SlotAction = 'create' | 'update' | 'unchanged';

/** Everything the plan compares, read at one Draft revision. */
const readDraftState = Effect.fn('ops-cli.workshop.dlc.read-draft-state')(function* (client: OperatorClient, draftId: string) {
  const editor = yield* readDraftEditor(client, draftId);
  const basic = yield* readDraftSection(client, draftId, 'basic');
  const relations = yield* readDraftSection(client, draftId, 'relations');
  const entries = yield* readDraftEntries(client, draftId);
  const replacements: DraftReplacement[] = [];
  for (const summary of entries.filter(isWorkshopReplacementEntry)) {
    replacements.push(yield* readDraftReplacement(client, draftId, summary.entryId));
  }
  const revision = editor.draft.revision;
  if ([basic, relations, ...replacements].some((read) => read.draftId !== draftId || read.revision !== revision)) {
    return yield* Effect.fail(failed(`Draft ${draftId} changed while reading it; read it again before planning`));
  }
  return {
    editor,
    version: 'version' in basic ? basic.version : null,
    relations: { dependencies: 'dependencies' in relations ? relations.dependencies : {}, conflicts: 'conflicts' in relations ? relations.conflicts : {} },
    additions: draftAdditions(entries),
    replacements,
  };
});

type DraftState = Effect.Success<ReturnType<typeof readDraftState>>;

const slotKey = (target: Readonly<{ packageId: string; entryId: string }>) => `${target.packageId}\u0000${target.entryId}`;

function planRelease(release: Release, state: DraftState, targets: readonly Readonly<{ entryId: string; kind: string; label: string }>[]) {
  const blockers: string[] = [];
  if (state.editor.package.packageId !== release.packageId) {
    blockers.push(`Draft package ${state.editor.package.packageId} is not ${release.packageId}`);
  }
  if (state.version !== release.version) {
    blockers.push(`Draft version ${state.version} must equal core version ${release.version}; update the basic section first`);
  }
  for (const addition of state.additions) {
    blockers.push(`Entry ${addition.entryId} adds a ${addition.type} entry; the DLC release has no additions`);
  }
  const slotIndexes = new Map(release.entries.map((entry, index) => [slotKey(entry.target), index]));
  const stored = new Map<number, DraftReplacement>();
  for (const replacement of state.replacements) {
    const { target, type } = replacement.entry;
    const index = slotIndexes.get(slotKey(target));
    if (index === undefined || type !== release.entries[index]!.type) {
      blockers.push(`Replacement ${replacement.entryId} (${type}) targets ${target.packageId} ${target.entryId}, which is not an injection target`);
    } else if (stored.has(index)) {
      blockers.push(`Replacements ${stored.get(index)!.entryId} and ${replacement.entryId} both target ${target.entryId}`);
    } else {
      stored.set(index, replacement);
    }
  }
  const offered = new Map(targets.map((target) => [target.entryId, target]));
  const slots = release.entries.map((entry, slotIndex) => {
    const original = offered.get(entry.target.entryId);
    if (original?.kind !== entry.type) {
      blockers.push(`Core ${release.version} offers no ${entry.type} entry ${entry.target.entryId} to replace`);
    }
    const existing = stored.get(slotIndex);
    const action: SlotAction = existing === undefined ? 'create'
      : safeCanonicalJsonEquals(
        [existing.entry.patch ?? null, existing.entry.textPatch ?? null],
        entry.type === 'regex' ? [entry.patch, null] : [null, entry.textPatch],
      ) ? 'unchanged' : 'update';
    return {
      slotIndex, target: entry.target.entryId, label: original?.label ?? null,
      action, entryId: existing?.entryId ?? null,
    };
  });
  const expected = { dependencies: release.dependencies, conflicts: release.conflicts };
  const relations = {
    action: safeCanonicalJsonEquals(state.relations, expected) ? 'unchanged' as const : 'update' as const,
    before: state.relations,
    after: expected,
  };
  return { blockers, relations, slots };
}

type Plan = ReturnType<typeof planRelease>;

const summarize = (plan: Plan) => ({
  relations: plan.relations.action,
  create: plan.slots.filter(({ action }) => action === 'create').length,
  update: plan.slots.filter(({ action }) => action === 'update').length,
  unchanged: plan.slots.filter(({ action }) => action === 'unchanged').length,
});

export default defineOperation(workshopDlcCharacterPoolContract, Effect.fn('ops-cli.workshop.dlc.character-pool')(function* (input, context) {
  const revision = Number(input.expectedRevision);
  const release = buildWorkshopCharacterPoolDlcRelease(input.coreVersion);
  const [owner] = new Set(release.entries.map(({ target }) => target.packageId));
  const client = yield* operatorClient(input.target, context);
  const state = yield* step(context, 'read-draft', Effect.gen(function* () {
    const current = yield* readDraftState(client, input.draft);
    requireRevision(current.editor, revision, input.target);
    const { draft, stage, permissions } = current.editor;
    if (draft.draftId !== input.draft || stage !== 'draft' || draft.frozen || !permissions.canEdit) {
      return yield* Effect.fail(failed(`Draft ${input.draft} is not mutable by this operator`));
    }
    return current;
  }));
  const targets = yield* step(context, 'read-replacement-targets', Effect.gen(function* () {
    const list = yield* readReplacementTargets(client, { ownerId: owner!, ownerVersion: release.version });
    if (list.ownerId !== owner || list.ownerVersion !== release.version) {
      return yield* Effect.fail(failed(`The replacement targets identify ${list.ownerId} ${list.ownerVersion}, not ${owner} ${release.version}`));
    }
    return list.entries;
  }));
  const plan = planRelease(release, state, targets);
  const planPath = yield* awaitPort(context.artifacts.writeJson('character-pool-plan.json', { release, plan }));
  const report = {
    target: input.target, draftId: input.draft, expectedRevision: revision,
    package: state.editor.package, packageId: release.packageId, version: release.version, coreVersion: input.coreVersion,
    summary: summarize(plan), relations: plan.relations, slots: plan.slots, blockers: plan.blockers,
  };
  if (plan.blockers.length > 0) {
    return {
      status: 'failed', artifactPath: planPath, data: { ...report, applied: false },
      reason: `The draft cannot become the ${release.packageId} ${release.version} release: ${plan.blockers.join('; ')}`,
    };
  }
  if (!input.apply) {
    context.steps.skip('write-draft', `Plan only: rerun with --apply to write the planned changes from revision ${revision}`);
    return { status: 'passed', artifactPath: planPath, data: { ...report, applied: false } };
  }

  let current = revision;
  const advance = (saved: Readonly<{ revision: number; changed: boolean }>) => {
    if (!saved.changed || saved.revision !== current + 1) {
      throw failed(`Draft ${input.draft} answered revision ${saved.revision} (changed: ${saved.changed}) after a write at revision ${current}`);
    }
    current = saved.revision;
  };
  if (plan.relations.action === 'update') {
    advance(yield* step(context, 'save-relations', updateDraftSection(client, input.draft, 'relations', {
      schemaVersion: 1,
      data: { expectedRevision: current, ...plan.relations.after },
    })));
  }
  const slots: Plan['slots'][number][] = [];
  for (const slot of plan.slots) {
    const entry = release.entries[slot.slotIndex]!;
    const command = { expectedRevision: current, ownerVersion: release.version, entry };
    if (slot.action === 'create') {
      const created = yield* step(context, `create-slot-${slot.slotIndex}`, createDraftReplacement(client, input.draft, command));
      advance(created);
      slots.push({ ...slot, entryId: created.entryId });
    } else {
      if (slot.action === 'update') {
        advance(yield* step(context, `update-slot-${slot.slotIndex}`, updateDraftReplacement(client, input.draft, slot.entryId!, command)));
      }
      slots.push(slot);
    }
  }
  const after = yield* step(context, 'verify-draft', Effect.gen(function* () {
    const readback = yield* readDraftState(client, input.draft);
    requireRevision(readback.editor, current, input.target);
    const verified = planRelease(release, readback, targets);
    const entryIds = new Set(slots.map(({ entryId }) => entryId));
    if (verified.blockers.length > 0 || verified.relations.action !== 'unchanged'
      || verified.slots.some(({ action, entryId }) => action !== 'unchanged' || !entryIds.has(entryId))) {
      return yield* Effect.fail(failed(`Draft ${input.draft} did not read back as the ${release.packageId} ${release.version} release`));
    }
    return describeDraft(readback.editor);
  }));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('character-pool.json', { release, plan, slots, after }));
  return {
    status: 'passed', artifactPath,
    data: { ...report, slots, applied: true, revision: current, changed: current !== revision },
  };
}));
