import { installationInjectionVersion, replacementOwnerChanged, replacementWrite, retainedBuiltinReplacement } from '@daoyuan/domain/tavern/installation';
import { isCardOwner } from '@daoyuan/content/workshop-identity';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { directoryRowIssues, directoryUids } from '@daoyuan/card-data/bundles';
import type { PublishedReplacement } from '@daoyuan/domain/entry-content';
import { matchesCardReplacement, type PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import type { WorkshopDymodVerifiedTransport } from '@daoyuan/rules/transport/verifier';
import { createPublishedReplacementMerger } from '@daoyuan/rules/entry/effective';
import { isWorkshopCharacterEntry, workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  createWorkshopEntryPatchBinder,
  replacementTargetsToRestore,
  workshopEntryPatchFailureLocation,
  workshopTextBaseVersion,
  workshopEntryPatchTargetKey as targetKey,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  isWorkshopTavernPlanReleaseExactV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernReplacementRecordV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import { characterPoolInstallationIssues, workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import * as Effect from 'effect/Effect';

import { verifyBuiltinInstallation, type WorkshopTavernPinnedCard } from './bundle-bindings';
import type { CaptureRecord } from './inventory';
import type { VerifiedEvidence } from './plan-materialization';
import {
  controlledCoreRecord, originalUnreachable, publishedOriginal, replacementFailure, tavernRuntimeEntryKind, writtenCoreRecord,
  type CoreCapture, type CoreReplacementRecord, type TavernRuntimeKind,
} from './kinds';
import {
  type PackageTargetReplacement,
} from './support';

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
    /** The entries whose published originals to load. */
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

type PlanPackage = WorkshopTavernApplyPlan['target' | 'source']['packages'][number];
type PlanReplacementTarget = Pick<PlanReplacement, 'target'>;

function replacementSide(
  plan: WorkshopTavernApplyPlan, name: 'source' | 'target', evidence: VerifiedEvidence, capture: CaptureRecord,
) {
  const packages: readonly PlanPackage[] = plan[name].packages;
  // The source may also contain markers from a different version after an interrupted upgrade.
  const byId = new Map<string, PlanPackage>();
  for (const pkg of packages) {
    const id = pkg.release.packageId;
    const installed = name === 'source' && capture.inventory?.releases.get(id);
    if (!installed || isWorkshopTavernPlanReleaseExactV1(installed, pkg.release)) byId.set(id, pkg);
  }
  const verified = (pkg: PlanPackage) => evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release));
  const bind = createWorkshopEntryPatchBinder(plan[name].installedBuiltinDlcs, id => {
    const pkg = byId.get(id);
    const material = pkg && verified(pkg);
    return pkg && material && { version: pkg.release.version, entries: workshopEntriesById(material.replacements) };
  }, version => workshopEntriesById(injectionReplacements(version)));
  return { name, byId, bind, verified };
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
  if (definition === undefined || definition.kind !== kind) {
    return replacementFailure(
      'replacement-target-unavailable',
      'The pinned card has no built-in entry of this kind',
      target,
    );
  }
  return yield* tavernRuntimeEntryKind(definition.kind).coreOriginal({
    definition, capture, target, originals: card.originals,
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

function declarationPatches(side: Side, record: Parameters<Side['bind']>[0]) {
  const result = side.bind(record);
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
/**
 * Package-only recovery on a card it cannot name leaves the recorded native
 * selection untouched, including built-in patches of card-owned targets.
 */
function retainedBuiltinRecords(capture: CaptureRecord, plan: WorkshopTavernApplyPlan) {
  const recorded = plan.source.installedBuiltinDlcs;
  if (plan.target.coreVersion !== undefined || !recorded) return [];
  return (capture.managedWorldbook?.ledger.replacements ?? []).filter(record => retainedBuiltinReplacement(record, recorded));
}

function assertSourceTargetsReconciled(plan: WorkshopTavernApplyPlan, side: Side, retained: readonly PlanReplacementTarget[]): void {
  const missing = replacementTargetsToRestore(plan.source.replacements, [...plan.target.replacements, ...retained], target =>
    !!side.byId.get(target.packageId)?.entries.some(({ entryId }) => entryId === target.entryId));
  if (missing.length) throw new TypeError('Plan omits an installed replacement target whose owner stays');
}

/** Include unpatched directories in the read set without writing them. */
function checkInjection(
  dlc: string,
  card: WorkshopTavernPinnedCard | null,
  capture: CoreCapture | null,
  replacements: readonly ResolvedReplacement[],
  coreTargets: CoreTargetWrite[],
) {
  const records = new Map(coreTargets.map(item => [item.key, item.written ?? item.record]));
  const [invalid] = characterPoolInstallationIssues(card?.coreVersion, dlc, replacements, {
    directoryUids, directoryRowIssues,
    effective(entryId) {
      const record = records.get(targetKey({ packageId: DAOYUAN_CORE_ID, entryId }));
      if (record?.kind === 'regex') return record.regex;
      if (record?.kind === 'worldbook') return { worldbook: record.entry };
    },
    directory(uid) {
      const primary = capture?.primary;
      const definition = card?.entries.find(({ sourceBinding }) =>
        sourceBinding.sourceType === 'worldbook' && sourceBinding.sourceId === uid);
      if (!capture || !primary || !definition) return;
      const { entryId } = definition;
      const key = targetKey({ packageId: DAOYUAN_CORE_ID, entryId });
      const record = records.get(key);
      const entry = record?.kind === 'worldbook' ? record.entry : capture.primaryEntry(primary, uid);
      if (!entry) return { entryId };
      if (!record) coreTargets.push({ key, record: { kind: 'worldbook', worldbookName: primary, entry }, written: null });
      return { entryId, record: entry };
    },
  });
  if (!invalid) return;
  const target = { packageId: DAOYUAN_CORE_ID, entryId: invalid.entryId };
  if (invalid.reason === 'directory') {
    return replacementFailure('replacement-patch-invalid', 'The effective directory cannot be filtered', target,
      { pointer: '/worldbook/content', failure: invalid.reason });
  }
  if (invalid.reason !== 'template') {
    return replacementFailure('replacement-target-unavailable', 'Missing character-pool binding', target,
      { failure: invalid.reason });
  }
  const resolved = replacements.find(item => targetKey(item.target) === targetKey(target))!;
  return replacementFailure('replacement-patch-invalid', 'A character-pool slot does not end with its reviewed body',
    target, {
      pointer: resolved.kind === 'worldbook' ? '/worldbook/content' : '/replaceString',
      failure: invalid.reason, contributors: resolved.declarations,
    });
}

/**
 * The record a built-in target's apply leaves: written in place with the
 * expected content when `replacementWrite` says so, keeping the live switch.
 * A host whose primary Worldbook writer changes switches only refuses a
 * Worldbook or Character body that would change, before any write.
 */
function coreTargetWrite(
  replacement: ResolvedReplacement,
  record: CoreReplacementRecord,
  sourceContent: WorkshopEntryPatchJson | undefined,
  rewritesWorldbookEntries: boolean,
): CoreTargetWrite {
  const written = replacementWrite(
    { content: replacement.content, sourceContent, write: replacement.write },
    record, content => writtenCoreRecord(record, content), controlledCoreRecord,
  );
  if (written && record.kind === 'worldbook' && !rewritesWorldbookEntries) {
    return replacementFailure(
      'host-capability-unavailable',
      'The host cannot rewrite a built-in Worldbook entry in place',
      replacement.target,
      { contributors: replacement.declarations },
    );
  }
  return Object.freeze({ key: targetKey(replacement.target), record, written });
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
  const pool = installationInjectionVersion(
    plan.target.coreVersion, plan.target.installedBuiltinDlcs, plan.target.packages.map(pkg => pkg.release),
  );
  const needsCard = plan.target.coreVersion !== undefined || pool !== undefined;
  const card = needsCard && input.coreCardSource !== null
    ? yield* input.coreCardSource.resolve({
        cardName: capture.state.cardName,
        cardManifest: input.verification.cardManifest,
        targetIds: new Set(plan.target.replacements.filter(({ target }) => isCardOwner(target.packageId)).map(({ target }) => target.entryId)),
      })
    : null;
  verifyBuiltinInstallation(capture, plan, card);
  if (!plan.source.replacements.length && !plan.target.replacements.length && !pool) {
    return { records: [], coreTargets: [], packageTargets: new Map() };
  }
  if (card && plan.target.coreVersion !== undefined && card.coreVersion !== plan.target.coreVersion) {
    const first = plan.target.replacements.find(({ target }) => isCardOwner(target.packageId));
    if (!first) throw new TypeError('Unexpected replacement card version');
    return replacementFailure('replacement-content-mismatch',
      'The plan was reviewed against another core version of this card',
      first.target, { contributors: first.declarations });
  }

  const targetSide = replacementSide(plan, 'target', evidence, capture);
  const sourceSide = replacementSide(plan, 'source', evidence, capture);
  const retained = retainedBuiltinRecords(capture, plan);
  assertSourceTargetsReconciled(plan, targetSide, retained);
  const sourceReplacements = new Map(plan.source.replacements.map((replacement) => (
    [targetKey(replacement.target), replacement] as const
  )));
  const coreCapture = card && {
    regexes: capture.characterRegexCapture.byId,
    primary: capture.state.bindings.primary,
    primaryEntry: capture.locators.primaryEntry,
    scripts: capture.locators.scripts.byId,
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
    const core = isCardOwner(target.packageId) ? yield* coreOriginal(card, coreCapture, target, kind) : null;
    const owner = core ?? packageOriginal(targetSide, target, kind)!;
    const ownerVersion = core ? plan.target.coreVersion! : targetSide.byId.get(target.packageId)!.release.version;
    const patches = declarationPatches(targetSide, replacement)!;
    // The source side: the recorded providers on the recorded owner version.
    // When verified evidence cannot derive it, a reconcile counts as a change.
    // A recorded owner version other than the final one is such a case: the
    // card was replaced or the owner changed version while patches remain, so
    // the target takes the content recomputed from the new original whatever
    // it holds, and no local edit is preserved.
    const recorded = sourceReplacements.get(targetKey(target));
    const ownerChanged = replacementOwnerChanged(recorded?.ownerVersion, ownerVersion);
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
          const entry = card && workshopEntriesById(card.entries).get(target.entryId);
          if (!card || !matchesCardReplacement(card, entry, target.packageId, kind)) return undefined;
          const { originals } = card;
          // Without the original a patch was written for, the failure is the read, not the patch.
          return originals?.status === 'unavailable'
            ? originalUnreachable(target, originals.error)
            : publishedOriginal(originals, target.entryId);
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

    const record = core?.record;
    const uid = record?.kind === 'worldbook' ? record.entry.uid : undefined;
    const injection = isWorkshopCharacterEntry(merged) ? merged.content.injection : undefined;
    const images = 'images' in merged.content ? merged.content.images : undefined;
    const resolved = {
      ...replacement, ownerVersion, content: merged.content,
      ...((injection || images?.length) && uid !== undefined && { builtinCharacter: { uid, ...(injection && { injection }) } }),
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
  if (pool) checkInjection(pool, card, coreCapture, replacements, coreTargets);
  return Object.freeze({
    records: [...ledgerReplacementRecords(replacements), ...retained],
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
