import { compileDirectory, directoryUids } from '@daoyuan/card-data/bundles';
import { workshopDirectoryController, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { BUNDLE_CORE_VERSION, bundleUid } from '@daoyuan/content/workshop-identity';
import type { PublishedReplacement } from '@daoyuan/domain/entry-content';
import { isCardCoreEntry, type CardBuiltinEntry, type PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import type { WorkshopDymodVerifiedTransport } from '@daoyuan/rules/transport/verifier';
import { createPublishedReplacementMerger } from '@daoyuan/rules/entry/effective';
import { isWorkshopCharacterEntry, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  bindWorkshopEntryPatches,
  replacementTargetsToRestore,
  workshopEntryPatchFailureLocation,
  workshopTextBaseVersion,
  workshopEntryPatchTargetKey as targetKey,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  workshopWorldbookTitle,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernReplacementRecordV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { characterPoolSlotIssues, workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import * as Effect from 'effect/Effect';

import type { CaptureRecord } from './inventory';
import type { VerifiedEvidence } from './plan-materialization';
import {
  controlledCoreRecord, replacementFailure, tavernRuntimeEntryKind, writtenCoreRecord,
  type CoreCapture, type CoreReplacementRecord, type TavernRuntimeKind,
} from './kinds';
import {
  replacementWrites,
  type PackageTargetReplacement,
} from './support';

/**
 * The registered card a session's character is, as far as replacement needs
 * it: its exact core version, its source-backed built-in entries and the
 * published originals of those entries that its card originals document
 * proved against them.
 */
export type WorkshopTavernPinnedCard = Readonly<{
  coreVersion: string;
  entries: readonly CardBuiltinEntry[];
  /**
   * Verified published originals by stable entry ID. A built-in target takes
   * its original from here; one without falls back to its captured record,
   * which stands for the original only while it is unmodified.
   */
  originals?: ReadonlyMap<string, WorkshopEntryPatchJson>;
}>;

/**
 * Port: the registered card source the originals of built-in targets come
 * from. The host independently identifies the card as
 * preview does, by the captured card name. Null when no registered card has
 * that name; every built-in target's original is then unavailable and the
 * plan is refused before any write.
 */
export type WorkshopTavernCoreCardSource = Readonly<{
  /** Without a card name, the manifest alone names a historical card version. */
  resolve(input: Readonly<{
    cardName?: string;
    targetIds: ReadonlySet<string>;
    cardManifest: PublishedCardManifest | undefined;
  }>): Effect.Effect<WorkshopTavernPinnedCard | null, unknown>;
}>;

type PlanReplacement = WorkshopTavernApplyPlan['target']['replacements'][number];

type ResolvedReplacement = PlanReplacement & Readonly<{
  builtinCharacter?: WorkshopTavernReplacementRecordV1['builtinCharacter'];
  ownerVersion: string;
  content: PublishedReplacement['content'];
}>;

/** A built-in target: where it lives and the record the apply leaves, if it writes one. */
export type CoreTargetWrite = Readonly<{
  key: string;
  record: CoreReplacementRecord;
  /** The in-place record the apply writes, keeping the live switch; null when it writes nothing. */
  written: CoreReplacementRecord | null;
}>;

type ReplacementResolution = Readonly<{
  records: WorkshopTavernReplacementRecordV1[];
  /** Package-owned targets, by entry key, for target materialization. */
  packageTargets: ReadonlyMap<string, PackageTargetReplacement>;
  /** Built-in targets with their captured physical record and planned write. */
  coreTargets: readonly CoreTargetWrite[];
}>;

function isCoreTarget(target: WorkshopTavernReplacementTargetV1): boolean {
  return target.packageId === DAOYUAN_CORE_ID;
}

type PlanPackage = WorkshopTavernApplyPlan['target' | 'source']['packages'][number];

function replacementSide(plan: WorkshopTavernApplyPlan, name: 'source' | 'target', evidence: VerifiedEvidence) {
  const packages: readonly PlanPackage[] = plan[name].packages;
  const byId = new Map(packages.map(pkg => [pkg.release.packageId, pkg]));
  return { name, byId, verified: (pkg: PlanPackage) => evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release)) };
}

type Side = ReturnType<typeof replacementSide>;

/** A target's decoded published original. */
type Original = Readonly<{ original: WorkshopEntryPatchJson }>;

const coreOriginal = Effect.fn('tavern.controller.core-original')(function* (
  card: WorkshopTavernPinnedCard | null,
  capture: CoreCapture | null,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
) {
  if (card === null || capture === null) {
    return replacementFailure(
      'replacement-original-unavailable',
      'The registered card source of this card is unavailable',
      target,
    );
  }
  const definition = workshopEntriesById(card.entries).get(target.entryId);
  if (definition === undefined || definition.kind !== kind
    || !isCardCoreEntry(card.coreVersion, definition)) {
    return replacementFailure(
      'replacement-target-unavailable',
      'The pinned card has no built-in entry of this kind',
      target,
    );
  }
  return yield* tavernRuntimeEntryKind(definition.kind).coreOriginal({
    definition, capture, target, published: card.originals?.get(definition.entryId),
  });
});

/** A package target's original: the exact owner release's signed entry. */
function packageOriginal(
  side: Side,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
): Original | undefined {
  const owner = side.byId.get(target.packageId);
  if (owner === undefined) {
    return side.name === 'target'
      ? replacementFailure('replacement-target-unavailable', 'The target owner is not installed', target)
      : undefined;
  }
  const verified = side.verified(owner);
  if (verified === undefined) {
    return side.name === 'target'
      ? replacementFailure('replacement-original-unavailable', 'The target owner release is not verified', target)
      : undefined;
  }
  const signed = workshopEntriesById(verified.entries).get(target.entryId);
  if (signed === undefined || signed.kind !== kind) {
    return side.name === 'target'
      ? replacementFailure('replacement-target-unavailable', 'The exact owner release has no such entry', target)
      : undefined;
  }
  return { original: signed.content };
}

function declarationPatches(side: Side, record: Pick<PlanReplacement, 'target' | 'kind' | 'declarations'>) {
  const result = bindWorkshopEntryPatches(record, ({ packageId, version }) => {
    const pkg = side.byId.get(packageId);
    const material = pkg?.release.version === version ? side.verified(pkg) : undefined;
    return material && workshopEntriesById(material.replacements);
  });
  if (result.patches) return result.patches;
  if (side.name === 'source') return undefined;
  return replacementFailure(
    result.reason,
    result.reason === 'replacement-original-unavailable'
      ? 'A declared patch has no verified release'
      : 'A declared patch is not signed for this target',
    record.target, { contributors: [result.ref] },
  );
}

function failMerge(
  target: WorkshopTavernReplacementTargetV1,
  result: Exclude<WorkshopEntryMergeResult, { status: 'merged' }>,
): never {
  switch (result.status) {
    case 'invalid-patch': {
      const { declaration, failure } = result.failures[0]!;
      const { pointer, ...location } = workshopEntryPatchFailureLocation(failure);
      return replacementFailure('replacement-patch-invalid', 'A patch cannot be applied to its target', target, {
        pointer: pointer ?? '',
        ...location,
        failure: failure.reason,
        contributors: [declaration],
      });
    }
    case 'conflict':
      return replacementFailure('replacement-conflict', 'Patches to one target cannot coexist', target, result.conflicts[0]);
    case 'invalid-result':
      return replacementFailure('replacement-conflict', 'Patches to one target combine into invalid content', target, {
        pointer: result.issues[0]?.pointer ?? '',
        contributors: result.contributors,
      });
  }
}

/**
 * Every target the captured Ledger records and whose owner entry stays must
 * be reconciled by the plan, with an empty provider set when its last patch
 * goes: otherwise a removed provider's edit would silently stay.
 */
function assertSourceTargetsReconciled(plan: WorkshopTavernApplyPlan, side: Side): void {
  const missing = replacementTargetsToRestore(plan.source.replacements, plan.target.replacements, target =>
    bundleUid(target.packageId, target.entryId) !== undefined
      || !!side.byId.get(target.packageId)?.entries.some(({ entryId }) => entryId === target.entryId));
  if (missing.length) throw new TypeError('Plan omits an installed replacement target whose owner stays');
}

/**
 * A plan that installs the character-pool DLC installs the release for the
 * exact core version of this card, and leaves all eight slot Regex with that
 * version's reviewed Workshop body, whatever other patches they received:
 * the runtime recognizes its slots by it.
 */
function assertCharacterPoolSlots(
  dlc: PlanPackage | undefined,
  card: WorkshopTavernPinnedCard | null,
  replacements: readonly (Pick<ResolvedReplacement, 'target' | 'declarations' | 'kind'> & { content: unknown })[],
): void {
  if (dlc === undefined) return;
  const [invalid] = characterPoolSlotIssues(card?.coreVersion, dlc.release.version, replacements);
  if (!invalid) return;
  if (invalid.reason !== 'template') {
    return replacementFailure('replacement-target-unavailable', 'The character-pool release does not patch this card version’s slot',
      { packageId: DAOYUAN_CORE_ID, entryId: invalid.entryId });
  }
  const resolved = replacements.find(item => isCoreTarget(item.target) && item.target.entryId === invalid.entryId)!;
  return replacementFailure('replacement-patch-invalid', 'A character-pool slot does not end with its reviewed body',
    resolved.target, { pointer: resolved.kind === 'worldbook' ? '/worldbook/content' : '/replaceString', contributors: resolved.declarations });
}

/**
 * Reconcile can preserve local content even when the signed result is valid.
 * Check what generation will actually read and track unpatched directories
 * in the same preflight and final readback scope without writing them.
 */
function checkEffectiveInjection(
  dlc: PlanPackage,
  card: WorkshopTavernPinnedCard,
  capture: CoreCapture,
  replacements: readonly ResolvedReplacement[],
  coreTargets: CoreTargetWrite[],
) {
  const records = new Map(coreTargets.map(item => [item.key, item.written ?? item.record]));
  assertCharacterPoolSlots(dlc, card, replacements.map(item => {
    const record = records.get(targetKey(item.target));
    if (record?.kind === 'regex') return { ...item, content: record.regex };
    if (record?.kind === 'worldbook') return { ...item, content: { worldbook: record.entry } };
    return item;
  }));
  for (const kind of Object.keys(directoryUids) as WorkshopDirectory[]) {
    const uid = directoryUids[kind];
    const definition = card.entries.find(entry =>
      entry.sourceBinding.sourceType === 'worldbook' && entry.sourceBinding.sourceId === uid);
    const target = {
      packageId: DAOYUAN_CORE_ID,
      entryId: definition?.entryId ?? workshopDirectoryController.controllers.find(controller =>
        controller.keys.includes(kind))!.entryId,
    };
    const key = targetKey(target);
    const record = records.get(key);
    const primary = capture.primary;
    const entry = record?.kind === 'worldbook' ? record.entry : primary && capture.primaryEntry(primary, uid);
    if (!definition || !primary || !entry || workshopWorldbookTitle(entry.name) !== workshopDirectoryController.names[kind]) {
      return replacementFailure('replacement-target-unavailable', 'Missing Workshop directory binding', target);
    }
    if (!compileDirectory(kind, entry.content)) {
      return replacementFailure('replacement-patch-invalid', 'The effective directory cannot be filtered', target,
        { pointer: '/worldbook/content' });
    }
    if (!record) coreTargets.push({ key, record: { kind: 'worldbook', worldbookName: primary, entry }, written: null });
  }
}

/**
 * The record a built-in target's apply leaves: written in place with the
 * expected content when `replacementWrites` says so, keeping the live switch.
 * A host whose primary Worldbook writer changes switches only refuses a
 * Worldbook or Character body that would change, before any write.
 */
function coreTargetWrite(
  replacement: ResolvedReplacement,
  record: CoreReplacementRecord,
  sourceContent: WorkshopEntryPatchJson | undefined,
  rewritesWorldbookEntries: boolean,
): CoreTargetWrite {
  const written = writtenCoreRecord(record, replacement.content);
  const writes = replacementWrites({
    restoresSigned: false,
    write: replacement.write,
    expected: controlledCoreRecord(written),
    source: sourceContent === undefined ? undefined : controlledCoreRecord(writtenCoreRecord(record, sourceContent)),
    current: controlledCoreRecord(record),
  });
  if (writes && record.kind === 'worldbook' && !rewritesWorldbookEntries) {
    return replacementFailure(
      'host-capability-unavailable',
      'The host cannot rewrite a built-in Worldbook entry in place',
      replacement.target,
      { contributors: replacement.declarations },
    );
  }
  return Object.freeze({ key: targetKey(replacement.target), record, written: writes ? written : null });
}

/**
 * Re-derives every replacement of a plan from verified material before any
 * write: each target's exact published original, the signed patches of its
 * final providers merged by the shared rules, and the expected-content hash
 * preview reviewed. Every failure names its target and stops the plan.
 */
export const resolvePlanReplacements = Effect.fn('tavern.controller.resolve-replacements')(function* (
  input: Readonly<{
    capture: CaptureRecord;
    plan: WorkshopTavernApplyPlan;
    evidence: VerifiedEvidence;
    coreCardSource: WorkshopTavernCoreCardSource | null;
    verification: WorkshopDymodVerifiedTransport;
    /** Whether the host can rewrite a primary Worldbook entry's content in place. */
    rewritesWorldbookEntries: boolean;
  }>,
): Effect.fn.Return<ReplacementResolution, unknown> {
  const { capture, plan, evidence } = input;
  const pool = plan.target.packages.find(({ release }) => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  if (!plan.source.replacements.length && !plan.target.replacements.length && !pool) {
    return { records: [], coreTargets: [], packageTargets: new Map() };
  }
  const targetSide = replacementSide(plan, 'target', evidence);
  const sourceSide = replacementSide(plan, 'source', evidence);
  assertSourceTargetsReconciled(plan, targetSide);
  const sourceReplacements = new Map(plan.source.replacements.map((replacement) => (
    [targetKey(replacement.target), replacement] as const
  )));
  const needsBundle = plan.target.replacements.some(({ target }) => bundleUid(target.packageId, target.entryId) !== undefined);
  const needsCard = plan.target.coreVersion !== undefined || pool !== undefined || needsBundle;
  const card = needsCard && input.coreCardSource !== null
    ? yield* input.coreCardSource.resolve({
        cardName: capture.state.cardName,
        cardManifest: input.verification.cardManifest
          ?? (needsBundle ? input.verification.historicalCard?.(BUNDLE_CORE_VERSION) : undefined),
        targetIds: new Set(plan.target.replacements.filter(({ target }) => isCoreTarget(target)).map(({ target }) => target.entryId)),
      })
    : null;
  if (card && plan.target.coreVersion !== undefined && card.coreVersion !== plan.target.coreVersion) {
    const first = plan.target.replacements.find(({ target }) => isCoreTarget(target))!;
    return replacementFailure('replacement-content-mismatch',
      'The plan was reviewed against another core version of this card',
      first.target, { contributors: first.declarations });
  }

  const coreCapture = card && {
    regexes: capture.characterRegexCapture.byId,
    primary: capture.state.bindings.primary,
    primaryEntry: capture.locators.primaryEntry,
    scripts: capture.locators.scripts.byId,
    managedScripts: capture.inventory?.scriptsById,
  };
  const replacements: ResolvedReplacement[] = [];
  const packageTargets = new Map<string, PackageTargetReplacement>();
  const coreTargets: CoreTargetWrite[] = [];
  const pending = [];
  const neededCards = new Map<string, Set<string>>();
  const bodyHashes = new Map<string, string>();
  for (const replacement of plan.target.replacements) {
    const { target } = replacement;
    const kind = replacement.kind;
    const core = isCoreTarget(target) ? yield* coreOriginal(card, coreCapture, target, kind) : null;
    const outgoing = !core && !targetSide.byId.has(target.packageId) && !replacement.declarations.length
      && bundleUid(target.packageId, target.entryId) !== undefined;
    const side = outgoing ? sourceSide : targetSide;
    const owner = core ?? packageOriginal(side, target, kind);
    if (!owner) return replacementFailure('replacement-original-unavailable', 'Missing outgoing bundle original', target);
    const ownerVersion = core ? plan.target.coreVersion! : side.byId.get(target.packageId)!.release.version;
    const patches = declarationPatches(targetSide, replacement)!;
    // The source side: the recorded providers on the recorded owner version.
    // When verified evidence cannot derive it, a reconcile counts as a change.
    // A recorded owner version other than the final one is such a case: the
    // card was replaced or the owner changed version while patches remain, so
    // the target takes the content recomputed from the new original whatever
    // it holds, and no local edit is preserved.
    const recorded = sourceReplacements.get(targetKey(target));
    const ownerChanged = recorded !== undefined && recorded.ownerVersion !== ownerVersion;
    const sourceOwner = ownerChanged ? undefined : core ?? packageOriginal(sourceSide, target, kind);
    const sourcePatches = sourceOwner === undefined
      ? undefined
      : recorded ? declarationPatches(sourceSide, recorded) : [];
    if (core) {
      for (const { textPatch } of [...patches, ...sourcePatches ?? []]) {
        if (!textPatch) continue;
        const version = workshopTextBaseVersion(owner.original, ownerVersion, textPatch, bodyHashes);
        if (!version) continue;
        const ids = neededCards.get(version) ?? new Set<string>();
        ids.add(target.entryId);
        neededCards.set(version, ids);
      }
    }
    pending.push({ replacement, kind, core, ownerVersion, owner, patches, sourceOwner, sourcePatches });
  }

  // Load each historical card once. A capture can only prove the current
  // card, never the original of a previous or later release.
  const cards = new Map<string, WorkshopTavernPinnedCard>();
  for (const [coreVersion, targetIds] of neededCards) {
    const cardManifest = input.verification.historicalCard?.(coreVersion);
    if (!cardManifest || !input.coreCardSource) continue;
    const historical = yield* input.coreCardSource.resolve({ targetIds, cardManifest });
    if (historical) cards.set(coreVersion, historical);
  }
  for (const { replacement, kind, core, ownerVersion, owner, patches, sourceOwner, sourcePatches } of pending) {
    const { target } = replacement;
    const history = {
      bodyHashes,
      historicalOriginal(version: string) {
        if (core) {
          const card = cards.get(version);
          return card && workshopEntriesById(card.entries).get(target.entryId)?.kind === kind
            ? card.originals?.get(target.entryId) : undefined;
        }
        const entries = input.verification.historicalEntries?.get(workshopTavernReleaseCoordinateKeyV1(target.packageId, version));
        const entry = entries && workshopEntriesById(entries).get(target.entryId);
        return entry?.kind === kind ? entry.content : undefined;
      },
    };
    const merge = createPublishedReplacementMerger(kind, owner.original, history);
    const merged = merge(patches);
    if (merged.status !== 'merged') return failMerge(target, merged);
    const contentSha256 = yield* Effect.promise(() => workshopReplacementContentSha256({
      target,
      kind,
      content: merged.content,
    }));
    if (contentSha256 !== replacement.contentSha256) {
      return replacementFailure(
        'replacement-content-mismatch',
        'The expected content differs from the content the plan was reviewed with',
        target,
        { contributors: replacement.declarations },
      );
    }

    let sourceContent: PublishedReplacement['content'] | undefined;
    if (sourceOwner && sourcePatches) {
      const sameOwner = sourceOwner.original === owner.original;
      const unchanged = sameOwner && sourcePatches.length === patches.length
        && sourcePatches.every((item, i) => item.patch === patches[i]!.patch && item.textPatch === patches[i]!.textPatch);
      const mergeSource = sameOwner ? merge : createPublishedReplacementMerger(kind, sourceOwner.original, history);
      const sourceMerged = unchanged ? merged : mergeSource(sourcePatches);
      if (sourceMerged.status === 'merged') sourceContent = sourceMerged.content;
    }

    const bundledUid = bundleUid(target.packageId, target.entryId);
    let record = core?.record;
    if (bundledUid !== undefined) {
      const definition = card?.entries.find(entry =>
        entry.sourceBinding.sourceType === 'worldbook' && entry.sourceBinding.sourceId === bundledUid);
      if (!definition || !card || !coreCapture || card.coreVersion !== BUNDLE_CORE_VERSION || definition.kind !== kind) {
        return replacementFailure('replacement-target-unavailable', 'Missing bundled target binding', target);
      }
      record = (yield* tavernRuntimeEntryKind(definition.kind).coreOriginal({
        definition, capture: coreCapture, target, published: owner.original,
      })).record;
    }
    const uid = record?.kind === 'worldbook' ? record.entry.uid : undefined;
    const injection = isWorkshopCharacterEntry(merged) ? merged.content.injection : undefined;
    const resolved = {
      ...replacement, ownerVersion, content: merged.content,
      ...(injection && uid !== undefined && { builtinCharacter: { uid, injection } }),
    };
    replacements.push(resolved);
    if (record) {
      coreTargets.push(coreTargetWrite(resolved, record, sourceContent, input.rewritesWorldbookEntries));
    } else {
      packageTargets.set(targetKey(target), Object.freeze({
        content: merged.content,
        sourceContent,
        write: replacement.write,
      }));
    }
  }
  assertCharacterPoolSlots(pool, card, replacements);
  if (pool && card?.coreVersion === BUNDLE_CORE_VERSION && coreCapture) {
    checkEffectiveInjection(pool, card, coreCapture, replacements, coreTargets);
  }
  return Object.freeze({
    records: ledgerReplacementRecords(replacements),
    packageTargets,
    coreTargets: Object.freeze(coreTargets),
  });
});

/** The Ledger's replacement records: every target that keeps a provider, entity images included. */
function ledgerReplacementRecords(
  replacements: readonly ResolvedReplacement[],
): WorkshopTavernReplacementRecordV1[] {
  return replacements
    .filter(({ declarations }) => declarations.length > 0)
    .map(({ target, kind, ownerVersion, declarations, content, builtinCharacter }) => {
      const images = 'images' in content ? content.images : undefined;
      return Object.freeze({
        target,
        kind,
        ownerVersion,
        declarations: [...declarations],
        ...(builtinCharacter && { builtinCharacter }),
        ...(images === undefined ? {} : { images: images.map((image) => ({ ...image, tags: [...image.tags] })) }),
      });
    });
}
