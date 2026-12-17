import type { ImageV2 } from '@daoyuan/content/images';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { mergePublishedReplacements } from '@daoyuan/rules/entry/effective';
import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  replacementTargetsToRestore,
  workshopEntryPatchTargetKey as targetKey,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  workshopTavernPlanReleaseKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernReplacementDeclarationV1,
  type WorkshopTavernReplacementRecordV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  characterPoolSlotIssues,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import * as Effect from 'effect/Effect';

import type { CaptureRecord } from './inventory';
import type { WorkshopDymodVerifiedReleaseMaterial } from '@daoyuan/rules/transport/verifier';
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
  resolve(input: Readonly<{
    cardName: string;
    targetIds: ReadonlySet<string>;
  }>): Effect.Effect<WorkshopTavernPinnedCard | null, unknown>;
}>;

type PlanReplacement = WorkshopTavernApplyPlan['target']['replacements'][number];

type ResolvedReplacement = Readonly<{
  target: WorkshopTavernReplacementTargetV1;
  kind: TavernRuntimeKind;
  /** The exact owner version whose original `content` was computed from. */
  ownerVersion: string;
  /** The final provider set, in merge order; empty restores the owner's original. */
  declarations: readonly WorkshopTavernReplacementDeclarationV1[];
  /** The merged expected Entry Content, or the owner's original without providers. */
  content: WorkshopEntryPatchJson;
  contentSha256: string;
  write: PlanReplacement['write'];
}>;

/** A built-in target: where it lives and the record the apply leaves, if it writes one. */
export type CoreTargetWrite = Readonly<{
  replacement: ResolvedReplacement;
  record: CoreReplacementRecord;
  /** The in-place record the apply writes, keeping the live switch; null when it writes nothing. */
  written: CoreReplacementRecord | null;
}>;

export type ReplacementResolution = Readonly<{
  replacements: readonly ResolvedReplacement[];
  /** Package-owned targets, by entry key, for target materialization. */
  packageTargets: ReadonlyMap<string, PackageTargetReplacement>;
  /** Built-in targets with their captured physical record and planned write. */
  coreTargets: readonly CoreTargetWrite[];
}>;

function isCoreTarget(target: WorkshopTavernReplacementTargetV1): boolean {
  return target.packageId === DAOYUAN_CORE_ID;
}

type PlanPackage = WorkshopTavernApplyPlan['target' | 'source']['packages'][number];

function indexEntries<T extends { entryId: string }>(entries: readonly T[]) {
  return new Map(entries.map(entry => [entry.entryId, entry]));
}

/** Index only releases used by a replacement, sharing verified material across both sides. */
function replacementSides(plan: WorkshopTavernApplyPlan, evidence: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial>) {
  const indexed = new Map<string, {
    entries: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial['entries'][number]>;
    replacements: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial['replacements'][number]>;
  }>();
  function verified(pkg: PlanPackage) {
    const key = workshopTavernPlanReleaseKeyV1(pkg.release);
    const known = indexed.get(key);
    if (known) return known;
    const material = evidence.get(key);
    if (!material) return undefined;
    const index = { entries: indexEntries(material.entries), replacements: indexEntries(material.replacements) };
    indexed.set(key, index);
    return index;
  }
  function side(name: 'source' | 'target') {
    const packages: readonly PlanPackage[] = plan[name].packages;
    return { name, byId: new Map(packages.map(pkg => [pkg.release.packageId, pkg])), verified };
  }
  return { sourceSide: side('source'), targetSide: side('target') };
}

type Side = ReturnType<typeof replacementSides>['targetSide'];

/** A target's decoded published original. */
type Original = Readonly<{ original: WorkshopEntryPatchJson }>;

const coreOriginal = Effect.fn('tavern.controller.core-original')(function* (
  card: WorkshopTavernPinnedCard | null,
  definitions: ReadonlyMap<string, CardBuiltinEntry>,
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
  const definition = definitions.get(target.entryId);
  if (definition === undefined || definition.kind !== kind) {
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
  const signed = verified.entries.get(target.entryId);
  if (signed === undefined || signed.kind !== kind) {
    return side.name === 'target'
      ? replacementFailure('replacement-target-unavailable', 'The exact owner release has no such entry', target)
      : undefined;
  }
  return { original: signed.content as unknown as WorkshopEntryPatchJson };
}

/** The signed patches of the declarations, in merge order. */
function declarationPatches(
  side: Side,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
  declarations: readonly WorkshopTavernReplacementDeclarationV1[],
): readonly WorkshopEntryPatchDeclaration[] | undefined {
  const patches: WorkshopEntryPatchDeclaration[] = [];
  for (const [loadOrder, declaration] of declarations.entries()) {
    const pkg = side.byId.get(declaration.packageId);
    const verified = pkg?.release.version === declaration.version
      ? side.verified(pkg)
      : undefined;
    const signed = verified?.replacements.get(declaration.entryId);
    if (
      signed === undefined
      || signed.kind !== kind
      || signed.target.packageId !== target.packageId
      || signed.target.entryId !== target.entryId
    ) {
      if (side.name === 'source') return undefined;
      return replacementFailure(
        verified === undefined ? 'replacement-original-unavailable' : 'replacement-patch-invalid',
        verified === undefined
          ? 'A declared patch has no verified release'
          : 'A declared patch is not signed for this target',
        target,
        { contributors: [declaration] },
      );
    }
    patches.push({ ...declaration, loadOrder, patch: signed.patch });
  }
  return patches;
}

function merge(kind: TavernRuntimeKind, owner: Original, declarations: readonly WorkshopEntryPatchDeclaration[]) {
  return declarations.length === 0
    ? { status: 'merged' as const, content: owner.original }
    : mergePublishedReplacements(kind, owner.original, declarations);
}

function failMerge(
  target: WorkshopTavernReplacementTargetV1,
  result: Exclude<WorkshopEntryMergeResult, { status: 'merged' }>,
): never {
  switch (result.status) {
    case 'invalid-patch': {
      const [first] = result.failures;
      return replacementFailure('replacement-patch-invalid', 'A patch cannot be applied to its target', target, {
        pointer: first!.failure.reason === 'operation-failed'
          ? first!.failure.pointer
          : first!.failure.issues[0]?.pointer ?? '',
        contributors: result.failures.map(({ declaration }) => declaration),
      });
    }
    case 'conflict':
      return replacementFailure('replacement-conflict', 'Patches to one target cannot coexist', target, {
        pointer: result.conflicts[0]!.pointer,
        contributors: result.conflicts[0]!.contributors,
      });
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
    side.byId.get(target.packageId)?.entries.some(({ entryId }) => entryId === target.entryId) ?? false);
  if (missing.length) throw new TypeError('Plan omits an installed replacement target whose owner stays');
}

/**
 * A plan that installs the character-pool DLC installs the release for the
 * exact core version of this card, and leaves all eight slot Regex with that
 * version's reviewed Workshop body, whatever other patches they received:
 * the runtime recognizes its slots by it.
 */
function assertCharacterPoolSlots(
  plan: WorkshopTavernApplyPlan,
  card: WorkshopTavernPinnedCard | null,
  replacements: readonly ResolvedReplacement[],
): void {
  const contract = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const dlc = plan.target.packages.find(({ release }) => release.packageId === contract.dlcPackageId);
  if (dlc === undefined) return;
  const [invalid] = characterPoolSlotIssues(card?.coreVersion, dlc.release.version, replacements, item => item.content);
  if (!invalid) return;
  if (invalid.reason !== 'template') {
    return replacementFailure('replacement-target-unavailable', 'The character-pool release does not patch this card version’s slot',
      { packageId: DAOYUAN_CORE_ID, entryId: invalid.entryId });
  }
  const resolved = replacements.find(item => isCoreTarget(item.target) && item.target.entryId === invalid.entryId)!;
  return replacementFailure('replacement-patch-invalid', 'A character-pool slot does not end with its reviewed body',
    resolved.target, { pointer: '/replaceString', contributors: resolved.declarations });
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
  return Object.freeze({ replacement, record, written: writes ? written : null });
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
    evidence: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial>;
    coreCardSource: WorkshopTavernCoreCardSource | null;
    /** Whether the host can rewrite a primary Worldbook entry's content in place. */
    rewritesWorldbookEntries: boolean;
  }>,
): Effect.fn.Return<ReplacementResolution, unknown> {
  const { capture, plan, evidence } = input;
  if (!plan.source.replacements.length && !plan.target.replacements.length
    && !plan.target.packages.some(({ release }) => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId)) {
    return { replacements: [], coreTargets: [], packageTargets: new Map() };
  }
  const { targetSide, sourceSide } = replacementSides(plan, evidence);
  assertSourceTargetsReconciled(plan, targetSide);
  const sourceReplacements = new Map(plan.source.replacements.map((replacement) => (
    [targetKey(replacement.target), replacement] as const
  )));
  const needsCard = plan.target.coreVersion !== undefined
    || targetSide.byId.has(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  const card = needsCard && input.coreCardSource !== null
    ? yield* input.coreCardSource.resolve({
        cardName: capture.state.cardName,
        targetIds: new Set(plan.target.replacements.filter(({ target }) => isCoreTarget(target)).map(({ target }) => target.entryId)),
      })
    : null;
  if (card && plan.target.coreVersion !== undefined && card.coreVersion !== plan.target.coreVersion) {
    const first = plan.target.replacements.find(({ target }) => isCoreTarget(target))!;
    return replacementFailure('replacement-content-mismatch',
      'The plan was reviewed against another core version of this card',
      first.target, { contributors: first.declarations });
  }

  const definitions = indexEntries(card?.entries ?? []);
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
  for (const replacement of plan.target.replacements) {
    const { target } = replacement;
    const kind = replacement.kind as TavernRuntimeKind;
    const core = isCoreTarget(target) ? yield* coreOriginal(card, definitions, coreCapture, target, kind) : null;
    const ownerVersion = core ? plan.target.coreVersion! : targetSide.byId.get(target.packageId)!.release.version;
    const owner = core ?? packageOriginal(targetSide, target, kind)!;
    const patches = declarationPatches(targetSide, target, kind, replacement.declarations)!;
    const merged = merge(kind, owner, patches);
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
      : declarationPatches(sourceSide, target, kind, recorded?.declarations ?? []);
    const sourceMerged = sourceOwner === undefined || sourcePatches === undefined
      ? undefined
      // Identical object references prove both sides used the same verified material, in order.
      : sourceOwner.original === owner.original && sourcePatches.length === patches.length
        && sourcePatches.every((item, index) => item.patch === patches[index]!.patch)
        ? merged
        : merge(kind, sourceOwner, sourcePatches);
    const sourceContent = sourceMerged?.status === 'merged' ? sourceMerged.content : undefined;

    const resolved: ResolvedReplacement = Object.freeze({
      target,
      kind,
      ownerVersion,
      declarations: replacement.declarations,
      content: merged.content,
      contentSha256,
      write: replacement.write,
    });
    replacements.push(resolved);
    if (core !== null) {
      coreTargets.push(coreTargetWrite(resolved, core.record, sourceContent, input.rewritesWorldbookEntries));
    } else {
      packageTargets.set(targetKey(target), Object.freeze({
        content: merged.content,
        sourceContent,
        write: replacement.write,
      }));
    }
  }
  assertCharacterPoolSlots(plan, card, replacements);
  return Object.freeze({
    replacements: Object.freeze(replacements),
    packageTargets,
    coreTargets: Object.freeze(coreTargets),
  });
});

/** The Ledger's replacement records: every target that keeps a provider, entity images included. */
export function ledgerReplacementRecords(
  resolution: ReplacementResolution | null,
): WorkshopTavernReplacementRecordV1[] {
  return (resolution?.replacements ?? [])
    .filter(({ declarations }) => declarations.length > 0)
    .map(({ target, kind, ownerVersion, declarations, content }) => {
      const images = isWorkshopEntityEntryKind(kind)
        ? (content as Readonly<{ images?: readonly ImageV2[] }>).images
        : undefined;
      return Object.freeze({
        target,
        kind,
        ownerVersion,
        declarations: [...declarations],
        ...(images === undefined ? {} : { images: images.map((image) => ({ ...image, tags: [...image.tags] })) }),
      }) as WorkshopTavernReplacementRecordV1;
    });
}
