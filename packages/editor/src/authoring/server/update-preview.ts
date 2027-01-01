import 'server-only';

import {
  isWorkshopEntityAddition,
  replacementLabel,
  workshopAddedEntries,
  workshopCandidateEntries,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { rebaseLocalPreviewEntriesV1, type LocalPreviewInstalledEntryV1 } from '@daoyuan/previewer/domain/proposal';
import {
  analyzeSubmissionReplacements,
  createWorkshopReplacementOriginals,
  prepareSubmissionReplacements,
  type WorkshopReplacementAnalysis,
} from '@daoyuan/rules/submission/replacements';
import type { WorkshopValidationCatalogPort } from '@daoyuan/validation/server/catalog';
import { readReplacementOriginals, type ValidationReplacementOriginalReader } from '@daoyuan/validation/server/replacement-originals';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';

import {
  WORKSHOP_OVERLAP_POINTERS,
  WORKSHOP_UPDATE_OVERLAP_LIMIT,
  workshopUpdateOutcomeSchema,
  type WorkshopDraftUpdatePreview,
  type WorkshopUpdateOutcome,
  type WorkshopUpdateOverlap,
} from '@daoyuan/editor/authoring/domain';

import { canReadCurrentDraft, readCurrentDraftSource, type CurrentDraftSource } from './current-draft-source';
import { draftEntryLabel, readDraftBaseline } from './draft-diff';
import { entityReplacements, readReplacementEdits } from './entity-replacements';
import type { DraftEntryResolver } from './section-read-query';

type DraftEntries = CurrentDraftSource['draft']['entries'];
type PublishedEntries = NonNullable<Effect.Success<ReturnType<typeof readDraftBaseline>>>['entries'];

/** Switches count as authored: whether an install lets Regex and scripts run is its own setting. */
const NO_EXECUTION_GATES = { regexExecution: null, scriptExecution: null };

/** The entries an install can switch, in ID order. Replacements follow the entry they replace. */
function switchableEntries(entries: DraftEntries | PublishedEntries) {
  return workshopCandidateEntries(entries).flatMap((entry) => (entry.operation === 'add' ? [entry] : []));
}

/** Runs the installer's update planner on simulated installs of the published version. */
function previewSwitches(published: PublishedEntries | null, draft: DraftEntries) {
  const target = switchableEntries(draft);
  const switchesAfter = (installed: readonly LocalPreviewInstalledEntryV1[]) => new Map(
    rebaseLocalPreviewEntriesV1(installed, target, NO_EXECUTION_GATES).map(({ entryId, enabled }) => [entryId, enabled]),
  );
  const enabledCount = (switches: ReturnType<typeof switchesAfter>) => [...switches.values()].filter(Boolean).length;
  const fresh = switchesAfter([]);
  const newInstall = enabledCount(fresh);
  if (published === null) return { additions: target.length, enabled: { newInstall, update: null }, entries: [] };

  const before = switchableEntries(published);
  const installed = rebaseLocalPreviewEntriesV1([], before, NO_EXECUTION_GATES);
  const updated = switchesAfter(installed);
  const publishedDefaults = new Map(before.map(({ entryId, defaultEnabled }) => [entryId, defaultEnabled]));

  function outcomeOf(entryId: string): WorkshopUpdateOutcome | null {
    if (!publishedDefaults.has(entryId)) return 'added';
    const carried = updated.get(entryId);
    if (carried === fresh.get(entryId)) return null;
    return carried ? 'stays-on' : 'stays-off';
  }
  const changed = target.flatMap(({ entryId, kind: type, defaultEnabled }) => {
    const outcome = outcomeOf(entryId);
    return outcome === null ? [] : [{
      entryId, type, outcome, label: draftEntryLabel(draft[entryId]!),
      publishedDefault: publishedDefaults.get(entryId) ?? null, draftDefault: defaultEnabled,
    }];
  });
  const removed = before.filter(({ entryId }) => !fresh.has(entryId)).map(({ entryId, kind: type, defaultEnabled }) => ({
    entryId, type, outcome: 'removed' as const, label: draftEntryLabel(published[entryId]!),
    publishedDefault: defaultEnabled, draftDefault: null,
  }));
  return {
    additions: target.length,
    enabled: {
      newInstall,
      update: {
        publishedDefaults: enabledCount(updated),
        allOff: enabledCount(switchesAfter(installed.map((entry) => ({ ...entry, enabled: false })))),
        unreadable: enabledCount(switchesAfter(installed.map((entry) => ({ ...entry, enabled: null, editable: false })))),
      },
    },
    // Rows read by outcome, with the switches that differ from a new install first.
    entries: workshopUpdateOutcomeSchema.options.flatMap((outcome) => (
      [...changed, ...removed].filter((entry) => entry.outcome === outcome)
    )),
  };
}

/** The additions that keep their ID, so an install can still have them on beside the replacements. */
function keptEntityAdditions(published: PublishedEntries | null, draft: DraftEntries) {
  const before = new Set(published === null ? [] : workshopAddedEntries(published).map(([entryId]) => entryId));
  return Object.entries(draft).flatMap(([entryId, entry]) => (
    before.has(entryId) && isWorkshopEntityAddition(entry) ? [{ entryId, ...entry.content }] : []
  ));
}
type KeptAddition = ReturnType<typeof keptEntityAdditions>[number];

/** What the comparison reads of a replacement. Its evaluation has checked the content against its kind. */
type EffectiveEntity = Readonly<{ worldbook: Pick<KeptAddition['worldbook'], 'content' | 'keys'> }>;

function groupBy<Item, Key>(items: readonly Item[], keysOf: (item: Item) => Iterable<Key>): ReadonlyMap<Key, readonly Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    for (const key of new Set(keysOf(item))) {
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  return groups;
}

/** Pairs kept additions with the replacements that have exactly the same text or share a trigger key. */
function findOverlaps(kept: readonly KeptAddition[], replacements: readonly WorkshopReplacementAnalysis[]) {
  const effective = replacements.flatMap(({ entryId, kind, target, evaluation }) => {
    if (!evaluation) return [];
    const { content } = evaluation;
    return [{ entryId, target, label: replacementLabel(kind, content), ...(content as EffectiveEntity).worldbook }];
  });
  const byText = groupBy(effective, ({ content }) => (content === '' ? [] : [content]));
  const byKey = groupBy(effective, ({ keys }) => keys.filter((key) => key !== ''));
  const overlaps: WorkshopUpdateOverlap[] = [];
  // Entries with a duplicate text come first, so that the limit drops shared keys before them.
  const ordered = [true, false].flatMap((duplicate) => kept.filter(({ worldbook }) => byText.has(worldbook.content) === duplicate));
  for (const { entryId, displayName, worldbook } of ordered) {
    const sameText = byText.get(worldbook.content) ?? [];
    const sharedKeys = groupBy(
      [...new Set(worldbook.keys)].flatMap((key) => (byKey.get(key) ?? []).map((replacement) => ({ key, replacement }))),
      ({ replacement }) => [replacement],
    );
    for (const replacement of new Set([...sameText, ...sharedKeys.keys()])) {
      if (overlaps.length === WORKSHOP_UPDATE_OVERLAP_LIMIT) return { overlaps, overlapsTruncated: true };
      const keys = sharedKeys.get(replacement)?.map(({ key }) => key) ?? [];
      overlaps.push({
        entryId, label: displayName,
        replacementId: replacement.entryId, replacementLabel: replacement.label, target: replacement.target,
        fields: [
          ...(sameText.includes(replacement) ? [WORKSHOP_OVERLAP_POINTERS.text] : []),
          ...(keys.length > 0 ? [WORKSHOP_OVERLAP_POINTERS.keys] : []),
        ],
        sharedKeys: keys,
      });
    }
  }
  return { overlaps, overlapsTruncated: false };
}

type UpdatePreviewSources = Readonly<{
  catalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
  createOriginalReader: () => ValidationReplacementOriginalReader;
  resolve: DraftEntryResolver;
}>;

/**
 * Previews what the saved Draft does to new and to existing installs, with
 * the installer's update planner and the replacement analysis that validation
 * runs. Uploaded edits and originals are read after the transaction, and only
 * when an entry that keeps its ID can meet a replacement.
 */
export function readDraftUpdatePreview(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  draftId: string,
  { catalog, createOriginalReader, resolve }: UpdatePreviewSources,
): Promise<(() => Promise<WorkshopDraftUpdatePreview>) | null> {
  return runPromise(Effect.gen(function* () {
    const source = yield* readCurrentDraftSource(transaction, draftId);
    if (!source || !canReadCurrentDraft(actor, source)) return null;
    const { draft, revision, packageId } = source;
    const baseline = yield* readDraftBaseline(transaction, source);
    const published = baseline?.entries ?? null;
    const preview = {
      draftId, revision, version: draft.version, baselineVersion: baseline?.package.version ?? null,
      ...previewSwitches(published, draft.entries),
    };
    const kept = keptEntityAdditions(published, draft.entries);
    const replacements = entityReplacements(draft);
    if (kept.length === 0 || Object.keys(replacements).length === 0) {
      return () => Promise.resolve({ ...preview, owners: [], overlaps: [], overlapsTruncated: false, unchecked: [] });
    }
    const { envelope: trustedCatalog } = yield* awaitPort(catalog.readCurrent(transaction));

    return () => runPromise(Effect.gen(function* () {
      const entries = yield* readReplacementEdits(source, replacements, resolve);
      const input = { packageId, trustedCatalog, draft: { data: { ...draft, entries } } };
      const { requests, declarations } = prepareSubmissionReplacements(input);
      const originals = yield* readReplacementOriginals(requests, createOriginalReader());
      const { replacements: analyzed } = analyzeSubmissionReplacements({
        ...input, replacementOriginals: createWorkshopReplacementOriginals(originals, declarations),
      });
      const owners = new Map(requests.map(({ target, ownerVersion }) => [target.packageId, ownerVersion]));
      return {
        ...preview,
        owners: [...owners].map(([ownerId, version]) => ({ ownerId, version })),
        ...findOverlaps(kept, analyzed),
        unchecked: analyzed.filter(({ evaluation }) => !evaluation).map(({ entryId, target, findings }) => ({
          entryId, target, reasons: findings.map(({ code, message }) => ({ code, message })),
        })),
      };
    }));
  }));
}
