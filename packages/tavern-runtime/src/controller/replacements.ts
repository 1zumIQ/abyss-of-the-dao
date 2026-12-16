import { projectScriptEntryToObservedTavernHelperScriptV1, type WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import type { ImageV2 } from '@daoyuan/content/images';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopPatchedEntryContentSchemaAt,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { isWorkshopEntityEntryKind, workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import {
  DAOYUAN_CORE_ID,
  mergeWorkshopEntryPatches,
  type WorkshopEntryPatchDeclaration,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import {
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernRegexObservableV2,
  projectWorkshopTavernWorldbookObservableV2,
  workshopTavernObservableHashPayloadV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernPlanReleaseKeyV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernObservableEntryV1,
  type WorkshopTavernObservedRegexV1,
  type WorkshopTavernReplacementDeclarationV1,
  type WorkshopTavernReplacementRecordV1,
  type WorkshopTavernReplacementTargetV1,
} from '@daoyuan/domain/tavern';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  invalidCharacterPoolSlots,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToTavernV2,
} from '@daoyuan/rules/tavern-projection';
import type { WorkshopDymodVerifiedTransport } from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernHostWorldbookEntry } from '../domain';
import type { CaptureRecord } from './inventory';
import { capturedTopLevelScripts, capturedScriptIdCounts, findWorldbook } from './inventory';
import type { TavernRuntimeKind, VerifiedEvidence } from './kinds';
import {
  entryKey,
  replacementWrites,
  targetMaterializationFailure,
  type FailureReason,
  type PackageTargetReplacement,
  type ReplacementEvidence,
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
 * from. Plan V3 pins no card, so the host identifies the card exactly as
 * preview does, by the captured card name. Null when no registered card has
 * that name; every built-in target's original is then unavailable and the
 * plan is refused before any write.
 */
export type WorkshopTavernCoreCardSource = Readonly<{
  resolve(input: Readonly<{
    cardName: string;
    verification: WorkshopDymodVerifiedTransport;
  }>): Effect.Effect<WorkshopTavernPinnedCard | null, unknown>;
}>;

type PlanReplacement = WorkshopTavernApplyPlan['target']['replacements'][number];

/** The captured built-in record a core target writes in place. */
type CoreReplacementRecord =
  | Readonly<{ kind: 'script'; script: WorkshopTavernObservedScriptV1 }>
  | Readonly<{ kind: 'regex'; regex: WorkshopTavernObservedRegexV1 }>
  | Readonly<{ kind: 'worldbook'; worldbookName: string; entry: WorkshopTavernHostWorldbookEntry }>;

/** One replacement target as this apply leaves it. */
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

const CONTRIBUTOR_EVIDENCE_LIMIT = 8;

function replacementFailure(
  reason: Extract<FailureReason, `replacement-${string}`> | 'host-capability-unavailable',
  message: string,
  target: WorkshopTavernReplacementTargetV1,
  detail: Readonly<{ pointer?: string; contributors?: readonly WorkshopEntryPatchDeclarationRef[] }> = {},
): never {
  const contributors = detail.contributors ?? [];
  const evidence: ReplacementEvidence = {
    kind: 'replacement',
    target: { packageId: target.packageId, entryId: target.entryId },
    ...(detail.pointer === undefined ? {} : { pointer: detail.pointer }),
    contributors: contributors.slice(0, CONTRIBUTOR_EVIDENCE_LIMIT).map(({ packageId, version, entryId }) => (
      { packageId, version, entryId }
    )),
    omittedContributorCount: Math.max(0, contributors.length - CONTRIBUTOR_EVIDENCE_LIMIT),
  };
  return targetMaterializationFailure(
    'replacements',
    reason,
    message,
    { packageId: target.packageId, entryId: target.entryId },
    evidence,
  );
}

function isCoreTarget(target: WorkshopTavernReplacementTargetV1): boolean {
  return target.packageId === DAOYUAN_CORE_ID;
}

function targetKey(target: WorkshopTavernReplacementTargetV1): string {
  return entryKey(target.packageId, target.entryId);
}

type PlanPackage = Readonly<{
  release: Readonly<{ packageId: string; version: string; artifactSha256: string; releaseDocumentSha256: string }>;
  contentVersion: WorkshopEntryContentVersion;
  entries: readonly Readonly<{ entryId: string }>[];
}>;

/** What one side of the plan (source or target) derives expected content from. */
type Side = Readonly<{
  packages: readonly PlanPackage[];
  evidence: ReadonlyMap<string, VerifiedEvidence>;
}>;

function sidePackage(side: Side, packageId: string): PlanPackage | undefined {
  return side.packages.find(({ release }) => release.packageId === packageId);
}

/** A target's exact published original and the Entry Content version its merged results validate at. */
type Original = Readonly<{ original: WorkshopEntryPatchJson; contentVersion: WorkshopEntryContentVersion }>;

/** A built-in target's original and the captured record it is written in place of. */
type CoreOriginal = Original & Readonly<{ record: CoreReplacementRecord }>;

const observableHash = Effect.fn('tavern.controller.replacement-observable-hash')(function* (
  entry: WorkshopTavernObservableEntryV1,
) {
  const payload = canonicalizeJson(workshopTavernObservableHashPayloadV1(entry));
  return `sha256:${yield* Effect.promise(() => digestSha256Hex(new TextEncoder().encode(payload)))}`;
});

/**
 * The behavior of a built-in record Workshop controls: everything apart from
 * its identity, native switch and unmanaged host metadata.
 */
export function controlledCoreRecord(record: CoreReplacementRecord): unknown {
  if (record.kind === 'script') {
    const { enabled: _enabled, ...body } = record.script;
    return body;
  }
  if (record.kind === 'regex') return projectWorkshopTavernRegexObservableV2(record.regex);
  const { extra: _extra, ...observed } = record.entry;
  return projectWorkshopTavernWorldbookObservableV2(observed);
}

/** A built-in record rewritten in place with `content`: its identity, name and live switch stay. */
function writtenCoreRecord(record: CoreReplacementRecord, content: WorkshopEntryPatchJson): CoreReplacementRecord {
  if (record.kind === 'script') {
    return { kind: 'script', script: projectScriptEntryToObservedTavernHelperScriptV1(
      content as Parameters<typeof projectScriptEntryToObservedTavernHelperScriptV1>[0],
      record.script.id, record.script.enabled,
    ) };
  }
  if (record.kind === 'regex') {
    return {
      kind: 'regex',
      regex: workshopTavernObservedRegexSchemaV1.parse(projectWorkshopDymodRegexToTavernV2(
        content as Parameters<typeof projectWorkshopDymodRegexToTavernV2>[0],
        record.regex.scriptName,
        record.regex.id,
        record.regex.enabled,
      )),
    };
  }
  const entity = content as Readonly<{ worldbook: Parameters<typeof projectWorkshopDymodWorldbookToTavernV2>[0] }>;
  return {
    kind: 'worldbook',
    worldbookName: record.worldbookName,
    entry: {
      ...projectWorkshopDymodWorldbookToTavernV2(entity.worldbook, record.entry.name, record.entry.enabled),
      uid: record.entry.uid,
      ...(record.entry.extra === undefined ? {} : { extra: record.entry.extra }),
    },
  };
}

function uniqueRegex(
  capture: CaptureRecord,
  binding: Readonly<{ sourceId: string; sourceName: string }>,
): WorkshopTavernObservedRegexV1 | null {
  const matches = capture.state.regexes.filter(({ id }) => id === binding.sourceId);
  return matches.length === 1 && matches[0]!.scriptName === binding.sourceName ? matches[0]! : null;
}

function primaryWorldbookEntry(
  capture: CaptureRecord,
  binding: Readonly<{ sourceId: number; sourceName: string }>,
): Readonly<{ worldbookName: string; entry: WorkshopTavernHostWorldbookEntry }> | null {
  const primary = capture.state.bindings.primary;
  const book = primary === null ? undefined : findWorldbook(capture.state, primary);
  if (book === undefined || book.unusableItems.some(({ id }) => id === binding.sourceId)) return null;
  const matches = book.entries.filter((entry) => entry.uid === binding.sourceId);
  return matches.length === 1 && matches[0]!.name === binding.sourceName
    ? { worldbookName: book.name, entry: matches[0]! }
    : null;
}

/** Restores a published original from a Tavern value; a value no content projects to has none. */
function restoredOriginal(
  target: WorkshopTavernReplacementTargetV1,
  restore: () => unknown,
): WorkshopEntryPatchJson {
  try {
    return restore() as WorkshopEntryPatchJson;
  } catch (cause) {
    return replacementFailure(
      'replacement-original-unavailable',
      `The built-in entry's original cannot be restored: ${cause instanceof Error ? cause.message : 'invalid value'}`,
      target,
    );
  }
}

type CoreKindOriginal<Definition extends CardBuiltinEntry> = (input: Readonly<{
  definition: Definition;
  capture: CaptureRecord;
  target: WorkshopTavernReplacementTargetV1;
  /** The verified published original from the card originals document, when it proved itself. */
  published: WorkshopEntryPatchJson | undefined;
}>) => Effect.Effect<CoreOriginal, unknown>;

type BuiltinOf<Kind extends CardBuiltinEntry['kind']> = Extract<CardBuiltinEntry, Readonly<{ kind: Kind }>>;

const regexCoreOriginal: CoreKindOriginal<BuiltinOf<'regex'>> = Effect.fn('tavern.controller.core-regex-original')(function* ({
  definition, capture, target, published,
}) {
  const binding = definition.sourceBinding;
  const regex = uniqueRegex(capture, binding);
  if (regex === null) {
    return replacementFailure('replacement-target-unavailable', 'The built-in Regex is not uniquely present', target);
  }
  const record = { kind: 'regex', regex } as const;
  if (published !== undefined) {
    return { original: published, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, record };
  }
  const stated = definition.tavernRegex;
  // The CardManifest states the Tavern original of some Regex. For another,
  // the captured Regex is its original only while its observable behavior
  // hashes to the manifest's.
  if (stated === undefined && (
    binding.tavernObservableHash === undefined
    || (yield* observableHash(projectWorkshopTavernRegexObservableV1(regex))) !== binding.tavernObservableHash
  )) {
    return replacementFailure(
      'replacement-original-unavailable',
      'The captured built-in Regex is not its published original',
      target,
    );
  }
  const tavernRegex = stated ?? { ...regex, enabled: definition.defaultEnabled };
  return {
    original: restoredOriginal(target, () => projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex })),
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    record,
  };
});

/**
 * A built-in Worldbook or Character entry's original is the verified one of
 * the card originals document. Without it, the captured record in the primary
 * Worldbook stands for it only while its Tavern observable behavior hashes to
 * the manifest's: the record is then the unmodified original. Its identity is
 * the record's UID and name with the manifest's default switch.
 */
const entityCoreOriginal: CoreKindOriginal<BuiltinOf<'worldbook' | 'character'>> = Effect.fn(
  'tavern.controller.core-entity-original',
)(function* ({ definition, capture, target, published }) {
  const binding = definition.sourceBinding;
  const located = primaryWorldbookEntry(capture, binding);
  if (located === null) {
    return replacementFailure(
      'replacement-target-unavailable',
      'The built-in Worldbook entry is not uniquely present',
      target,
    );
  }
  const record = { kind: 'worldbook', worldbookName: located.worldbookName, entry: located.entry } as const;
  if (published !== undefined) {
    return { original: published, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, record };
  }
  const { extra: _extra, ...observed } = located.entry;
  const observable = projectWorkshopTavernWorldbookObservableV2(observed);
  if (
    observable.kind !== 'worldbook'
    || binding.tavernObservableHash === undefined
    || (yield* observableHash(projectWorkshopTavernObservableV2ToV1(observable))) !== binding.tavernObservableHash
  ) {
    return replacementFailure(
      'replacement-original-unavailable',
      'The captured built-in entry is not its published original',
      target,
    );
  }
  return {
    original: restoredOriginal(target, () => projectTavernOriginalToWorkshopEntryContent({
      kind: definition.kind,
      observable,
      identity: {
        id: located.entry.uid,
        comment: located.entry.name,
        enabled: definition.defaultEnabled,
        displayName: located.entry.name,
      },
    })),
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    record,
  };
});

/** How a built-in entry of each CardManifest kind yields its original. */
const coreKindOriginals: Readonly<{
  [Kind in CardBuiltinEntry['kind']]: CoreKindOriginal<BuiltinOf<Kind>>;
}> = {
  regex: regexCoreOriginal,
  worldbook: entityCoreOriginal,
  character: entityCoreOriginal,
  script: Effect.fn('tavern.controller.core-script-original')(function* ({ definition, capture, target, published }) {
    const binding = definition.sourceBinding;
    const script = capturedTopLevelScripts(capture.state).find(item => item.id === binding.sourceId);
    if (!script || script.name !== binding.sourceName || capturedScriptIdCounts(capture.state).get(script.id) !== 1
      || capture.inventory?.scriptsById.has(script.id)) {
      return replacementFailure('replacement-target-unavailable', 'The built-in script is not uniquely present', target);
    }
    const record = { kind: 'script', script } as const;
    if (published !== undefined) return { record, original: published, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION };
    const source = { ...script, enabled: definition.defaultEnabled };
    const hash = yield* Effect.promise(() => digestSha256Hex(new TextEncoder().encode(canonicalizeJson(source))));
    if (`sha256:${hash}` !== binding.contentHash) {
      return replacementFailure('replacement-original-unavailable', 'The captured script differs from the published original', target);
    }
    const { id: _id, ...body } = source;
    return { record, original: body as WorkshopEntryPatchJson, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION };
  }),
};

const coreOriginal = Effect.fn('tavern.controller.core-original')(function* (
  card: WorkshopTavernPinnedCard | null,
  capture: CaptureRecord,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
) {
  if (card === null) {
    return replacementFailure(
      'replacement-original-unavailable',
      'The registered card source of this card is unavailable',
      target,
    );
  }
  const definition = card.entries.find(({ entryId }) => entryId === target.entryId);
  if (definition === undefined || definition.kind !== kind) {
    return replacementFailure(
      'replacement-target-unavailable',
      'The pinned card has no built-in entry of this kind',
      target,
    );
  }
  const original = coreKindOriginals[definition.kind] as CoreKindOriginal<CardBuiltinEntry>;
  return yield* original({ definition, capture, target, published: card.originals?.get(definition.entryId) });
});

/** A package target's original: the exact owner release's signed entry. */
function packageOriginal(
  side: Side,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
  strict: boolean,
): Original | undefined {
  const owner = sidePackage(side, target.packageId);
  if (owner === undefined) {
    return strict
      ? replacementFailure('replacement-target-unavailable', 'The target owner is not installed', target)
      : undefined;
  }
  const verified = side.evidence.get(workshopTavernPlanReleaseKeyV1(owner.release));
  if (verified === undefined) {
    return strict
      ? replacementFailure('replacement-original-unavailable', 'The target owner release is not verified', target)
      : undefined;
  }
  const signed = verified.material.entries.find(({ entryId }) => entryId === target.entryId);
  if (signed === undefined || signed.kind !== kind) {
    return strict
      ? replacementFailure('replacement-target-unavailable', 'The exact owner release has no such entry', target)
      : undefined;
  }
  return { original: signed.content as unknown as WorkshopEntryPatchJson, contentVersion: owner.contentVersion };
}

/** The signed patches of the declarations, in merge order. */
function declarationPatches(
  side: Side,
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
  declarations: readonly WorkshopTavernReplacementDeclarationV1[],
  strict: boolean,
): readonly WorkshopEntryPatchDeclaration[] | undefined {
  const patches: WorkshopEntryPatchDeclaration[] = [];
  for (const [loadOrder, declaration] of declarations.entries()) {
    const pkg = sidePackage(side, declaration.packageId);
    const verified = pkg?.release.version === declaration.version
      ? side.evidence.get(workshopTavernPlanReleaseKeyV1(pkg.release))
      : undefined;
    const signed = verified?.material.replacements.find(({ entryId }) => entryId === declaration.entryId);
    if (
      signed === undefined
      || signed.kind !== kind
      || signed.target.packageId !== target.packageId
      || signed.target.entryId !== target.entryId
    ) {
      if (!strict) return undefined;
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

type Merged = Readonly<{ status: 'merged'; content: WorkshopEntryPatchJson }>
  | Readonly<{ status: 'failed'; fail: () => never }>;

function merge(
  target: WorkshopTavernReplacementTargetV1,
  kind: TavernRuntimeKind,
  owner: Original,
  declarations: readonly WorkshopEntryPatchDeclaration[],
): Merged {
  if (declarations.length === 0) return { status: 'merged', content: owner.original };
  const result = mergeWorkshopEntryPatches({
    original: owner.original,
    declarations,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: workshopPatchedEntryContentSchemaAt(owner.contentVersion, kind, 'published'),
  });
  switch (result.status) {
    case 'merged':
      return { status: 'merged', content: result.content };
    case 'invalid-patch': {
      const [first] = result.failures;
      return {
        status: 'failed',
        fail: () => replacementFailure('replacement-patch-invalid', 'A patch cannot be applied to its target', target, {
          pointer: first!.failure.reason === 'operation-failed'
            ? first!.failure.pointer
            : first!.failure.issues[0]?.pointer ?? '',
          contributors: result.failures.map(({ declaration }) => declaration),
        }),
      };
    }
    case 'conflict':
      return {
        status: 'failed',
        fail: () => replacementFailure('replacement-conflict', 'Patches to one target cannot coexist', target, {
          pointer: result.conflicts[0]!.pointer,
          contributors: result.conflicts[0]!.contributors,
        }),
      };
    case 'invalid-result':
      return {
        status: 'failed',
        fail: () => replacementFailure('replacement-conflict', 'Patches to one target combine into invalid content', target, {
          pointer: result.issues[0]?.pointer ?? '',
          contributors: result.contributors,
        }),
      };
  }
}

/**
 * Every target the captured Ledger records and whose owner entry stays must
 * be reconciled by the plan, with an empty provider set when its last patch
 * goes: otherwise a removed provider's edit would silently stay.
 */
function assertSourceTargetsReconciled(plan: WorkshopTavernApplyPlan): void {
  const reconciled = new Set(plan.target.replacements.map(({ target }) => targetKey(target)));
  for (const { target } of plan.source.replacements) {
    const ownerStays = isCoreTarget(target) || plan.target.packages.some(({ release, entries }) => (
      release.packageId === target.packageId && entries.some(({ entryId }) => entryId === target.entryId)
    ));
    if (ownerStays && !reconciled.has(targetKey(target))) {
      throw new TypeError('Plan omits an installed replacement target whose owner stays');
    }
  }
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
  const slots = new Map(replacements.filter(item => isCoreTarget(item.target)).map(item => [item.target.entryId, item]));
  const [invalid] = invalidCharacterPoolSlots(dlc.release.version, id => slots.get(id)?.content);
  if (!card || card.coreVersion !== dlc.release.version || (invalid && !slots.has(invalid.sourceEntryId))) {
    return replacementFailure('replacement-target-unavailable', 'The character-pool release does not patch this card version’s slot',
      { packageId: DAOYUAN_CORE_ID, entryId: (invalid ?? contract.members[0]!).sourceEntryId });
  }
  if (invalid) {
    const resolved = slots.get(invalid.sourceEntryId)!;
    return replacementFailure('replacement-patch-invalid', 'A character-pool slot does not end with its reviewed body',
      resolved.target, { pointer: '/replaceString', contributors: resolved.declarations });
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
    evidence: ReadonlyMap<string, VerifiedEvidence>;
    verification: WorkshopDymodVerifiedTransport;
    coreCardSource: WorkshopTavernCoreCardSource | null;
    /** Whether the host can rewrite a primary Worldbook entry's content in place. */
    rewritesWorldbookEntries: boolean;
  }>,
): Effect.fn.Return<ReplacementResolution, unknown> {
  const { capture, plan, evidence } = input;
  assertSourceTargetsReconciled(plan);
  const targetSide: Side = { packages: plan.target.packages, evidence };
  const sourceSide: Side = { packages: plan.source.packages, evidence };
  const sourceReplacements = new Map(plan.source.replacements.map((replacement) => (
    [targetKey(replacement.target), replacement] as const
  )));
  const needsCard = [...plan.target.replacements, ...plan.source.replacements].some(({ target }) => isCoreTarget(target))
    || plan.target.packages.some(({ release }) => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  const card = needsCard && input.coreCardSource !== null
    ? yield* input.coreCardSource.resolve({ cardName: capture.snapshot.cardName, verification: input.verification })
    : null;

  const replacements: ResolvedReplacement[] = [];
  const packageTargets = new Map<string, PackageTargetReplacement>();
  const coreTargets: CoreTargetWrite[] = [];
  for (const replacement of plan.target.replacements) {
    const { target } = replacement;
    const kind = replacement.kind as TavernRuntimeKind;
    const core = isCoreTarget(target) ? yield* coreOriginal(card, capture, target, kind) : null;
    // A built-in target's owner is the card this session's character is; the
    // plan schema already binds a package target's owner version to its release.
    if (core !== null && card!.coreVersion !== replacement.ownerVersion) {
      return replacementFailure(
        'replacement-content-mismatch',
        'The plan was reviewed against another core version of this card',
        target,
        { contributors: replacement.declarations },
      );
    }
    const owner = core ?? packageOriginal(targetSide, target, kind, true)!;
    const merged = merge(target, kind, owner, declarationPatches(targetSide, target, kind, replacement.declarations, true)!);
    if (merged.status === 'failed') return merged.fail();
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
    const ownerChanged = recorded !== undefined && recorded.ownerVersion !== replacement.ownerVersion;
    const sourceOwner = ownerChanged ? undefined : core ?? packageOriginal(sourceSide, target, kind, false);
    const sourcePatches = sourceOwner === undefined
      ? undefined
      : declarationPatches(sourceSide, target, kind, recorded?.declarations ?? [], false);
    const sourceMerged = sourceOwner === undefined || sourcePatches === undefined
      ? undefined
      : merge(target, kind, sourceOwner, sourcePatches);
    const sourceContent = sourceMerged?.status === 'merged' ? sourceMerged.content : undefined;

    const resolved: ResolvedReplacement = Object.freeze({
      target,
      kind,
      ownerVersion: replacement.ownerVersion,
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
