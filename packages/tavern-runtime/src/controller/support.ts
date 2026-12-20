import type { PublishedReplacement } from '@daoyuan/domain/entry-content';
import { workshopEntryKey } from '@daoyuan/content/workshop-identity';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import type {
  WorkshopTavernApplyPlan,
  WorkshopTavernPlanReleaseV1,
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { canonicalJsonEquals, encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import { releaseOwnedBytes } from '@daoyuan/schema/owned-bytes';
import * as Effect from 'effect/Effect';

import {
  controlEntryKindOf,
  type CharacterScriptSynchronization,
  type WorkshopTavernHostWorldbookEntry,
  type WorkshopTavernInstallationLedger,
} from '../domain';

const SOURCE_TARGET_APPLY_HASH_DOMAIN =
  'daoyuan.workshop.tavern.source-target-apply.v1';

export type PlanEntryIdentity = Readonly<
  Pick<WorkshopTavernPlanReleaseV1, 'packageId' | 'version' | 'artifactSha256'>
  & Pick<WorkshopTavernApplyPlan['source']['packages'][number]['entries'][number], 'entryId' | 'kind'>
>;

export type LocatedLedgerEntry = WorkshopTavernInstallationLedger['packages'][number]['entries'][number]
  & Pick<PlanEntryIdentity, 'packageId' | 'version' | 'artifactSha256'>;

/**
 * The expected content in-place replacements give one package-owned target
 * entry: `content` from the target providers on the target owner version,
 * `sourceContent` from the source providers on the source owner version, or
 * undefined when verified evidence cannot derive it. `write` is the plan's:
 * see `replacementWrites`.
 */
export type PackageTargetReplacement<K extends PlanEntryIdentity['kind'] = PlanEntryIdentity['kind']> = Readonly<{
  content: PublishedReplacement<K>['content'];
  sourceContent: PublishedReplacement<K>['content'] | undefined;
  write: WorkshopTavernApplyPlan['target']['replacements'][number]['write'];
}>;

/**
 * Whether an apply writes an in-place replacement target, comparing the
 * content Workshop controls (never the native switch or unmanaged host
 * metadata). A target the apply (re)writes from signed material, or that is
 * missing, takes the expected content. Content already equal to it needs no
 * write. Otherwise `restore` writes, and `reconcile` writes only when the
 * expected content changed between source and target, so local edits stay
 * while the providers' result is unchanged; an underivable source counts as
 * a change.
 */
export function replacementWrites(input: Readonly<{
  restoresSigned: boolean;
  write: PackageTargetReplacement['write'];
  expected: unknown;
  source: unknown;
  current: unknown;
}>): boolean {
  if (input.restoresSigned || input.current === null) return true;
  if (canonicalJsonEquals(input.expected, input.current)) return false;
  return input.write === 'restore'
    || input.source === undefined
    || !canonicalJsonEquals(input.expected, input.source);
}

export type ResolvedWorldbookEntry = Readonly<{
  identity: PlanEntryIdentity;
  entry: WorkshopTavernHostWorldbookEntry;
}>;

export type ResolvedRegexEntry = MaterializedSourceRegexEntry & Readonly<{
  expected: WorkshopTavernObservedRegexV1 | null;
  mutation: 'none' | 'enabled' | 'content-restoring-signed';
}>;

export type MaterializedSourceRegexEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'regex' }>;
  regex: WorkshopTavernObservedRegexV1;
}>;

/** A managed top-level script located by its Ledger script ID. */
export type MaterializedSourceScriptEntry = Readonly<{
  identity: PlanEntryIdentity & Readonly<{ kind: 'script' }>;
  script: WorkshopTavernObservedScriptV1;
}>;

/**
 * `enabled` changes only the switch of the stored script, keeping its
 * current body and runtime state; `content` writes the signed body.
 */
export type ResolvedScriptEntry = MaterializedSourceScriptEntry & Readonly<{
  expected: WorkshopTavernObservedScriptV1 | null;
  mutation: 'none' | 'enabled' | 'content';
}>;

export type MaterializedApplySource = Readonly<{
  packages: WorkshopTavernInstallationLedger['packages'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly MaterializedSourceRegexEntry[];
  scripts: readonly MaterializedSourceScriptEntry[];
}>;

export type MaterializedApplyTarget = Readonly<{
  installedBuiltinDlcs?: WorkshopTavernInstallationLedger['installedBuiltinDlcs'];
  automaticBuiltinDlcs?: WorkshopTavernInstallationLedger['automaticBuiltinDlcs'];
  coreVersion?: WorkshopTavernInstallationLedger['coreVersion'];
  managedName: string;
  packages: WorkshopTavernInstallationLedger['packages'];
  /** The Ledger's replacement records after this apply. */
  replacements: WorkshopTavernInstallationLedger['replacements'];
  worldbookEntries: readonly ResolvedWorldbookEntry[];
  regexes: readonly ResolvedRegexEntry[];
  regexIds: ReadonlySet<string>;
  scripts: readonly ResolvedScriptEntry[];
  scriptsById: ReadonlyMap<string, WorkshopTavernObservedScriptV1>;
}>;

export type FailureField = NonNullable<
  WorkshopTavernFailureDiagnostic['field']
>;

export type FailureReason = NonNullable<
  WorkshopTavernFailureDiagnostic['reason']
>;

/** The package entry a rejection concerns, when the owner knows it. */
type FailureSubject = Readonly<{ packageId: string; entryId?: string }>;

/** At most this many observed Regexes enter one piece of evidence. */
const REGEX_EVIDENCE_LIMIT = 8;

/** One captured character Regex a check looked at; never its body. */
type ObservedRegexEvidence = Readonly<{
  /** 1-based position in the captured character Regex list. */
  position: number;
  id: string;
  enabled: boolean;
}>;

/**
 * Console/Sentry-only operands of a rejected Regex identity check, never
 * sent on the Tavern wire. Null means the value was not available to the
 * check, not that it was empty.
 */
type RegexIdentityEvidence = Readonly<{
  kind: 'regex-identity';
  check:
    | 'ledger-recorded-regex-id'
    | 'source-regex-switch'
    | 'source-regex-unclaimed'
    | 'unique-target-regex-id'
    | 'target-regex-local-collision'
    | 'signed-marker-content';
  scope: 'character';
  /** The ID the Installation Ledger records for the entry. */
  recordedRegexId: string | null;
  /** The ID of the Regex the check compared with the record. */
  comparedRegexId: string | null;
  /** Every captured character Regex with the compared or recorded ID. */
  observed: readonly ObservedRegexEvidence[];
  omittedObservedCount: number;
  /** Planned and captured switches, when the switch was compared. */
  plannedEnabled?: boolean;
  /** Field names whose values differ from the signed or expected body. */
  differingFields?: readonly string[];
}>;

/**
 * Console/Sentry-only: where an unclaimed marked Worldbook entry was and
 * what marked it, never its name or content.
 */
type WorldbookMarkerEvidence = Readonly<{
  kind: 'worldbook-marker';
  worldbook: 'managed' | 'other';
  marker: 'identity' | 'invalid-identity' | 'name';
}>;

/**
 * Console/Sentry-only: how the scripts SillyTavern loaded compared with the
 * stored collection when a script write was refused, in counts and
 * difference classes, never a script's source, name or ID. A refusal from
 * an owner bridge that predates the comparison carries none.
 */
type ScriptSynchronizationEvidence = Readonly<{ kind: 'script-synchronization' }> & CharacterScriptSynchronization;

/**
 * Console/Sentry-only: which replacement target blocked a plan, at which
 * JSON Pointer and by which declarations, bounded. Never content.
 */
export type ReplacementEvidence = Readonly<{
  kind: 'replacement';
  target: Readonly<{ packageId: string; entryId: string }>;
  pointer?: string;
  line?: number;
  /** Why an invalid patch fails. */
  failure?: string;
  /** The authoring version of an owner conflict or a text failure. */
  baseVersion?: string;
  contributors: readonly Readonly<{ packageId: string; version: string; entryId: string }>[];
  omittedContributorCount: number;
}>;

type FailureEvidence =
  | RegexIdentityEvidence
  | WorldbookMarkerEvidence
  | ScriptSynchronizationEvidence
  | ReplacementEvidence;

/** Every captured Regex carrying one of the IDs, bounded with an omitted count. */
export function observedRegexEvidence(
  regexes: readonly WorkshopTavernObservedRegexV1[],
  ids: readonly (string | null)[],
): Pick<RegexIdentityEvidence, 'observed' | 'omittedObservedCount'> {
  const wanted = new Set(ids.filter((id): id is string => id !== null));
  const observed = regexes.flatMap((regex, index) => (
    wanted.has(regex.id) ? [{ position: index + 1, id: regex.id, enabled: regex.enabled }] : []
  ));
  return {
    observed: observed.slice(0, REGEX_EVIDENCE_LIMIT),
    omittedObservedCount: Math.max(0, observed.length - REGEX_EVIDENCE_LIMIT),
  };
}

/** Names the top-level fields that differ; values never leave the check. */
export function differingRegexFields(
  observed: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, unknown>>,
): readonly string[] {
  return [...new Set([...Object.keys(observed), ...Object.keys(expected)])]
    .filter((field) => !canonicalJsonEquals(observed[field] ?? null, expected[field] ?? null))
    .sort()
    .slice(0, 16);
}

export class WorkshopTavernTargetMaterializationError extends TypeError {
  constructor(
    readonly field: Extract<
      FailureField,
      'plan' | 'regexes' | 'worldbook' | 'worldbook-bindings' | 'character-scripts' | 'replacements'
    >,
    readonly reason: FailureReason,
    message: string,
    options?: ErrorOptions & Readonly<{
      subject?: FailureSubject;
      evidence?: FailureEvidence;
    }>,
  ) {
    super(message, options);
    this.name = 'WorkshopTavernTargetMaterializationError';
    this.subject = options?.subject;
    this.evidence = options?.evidence;
  }

  readonly subject: FailureSubject | undefined;
  readonly evidence: FailureEvidence | undefined;
}

export function targetMaterializationFailure(
  field: WorkshopTavernTargetMaterializationError['field'],
  reason: FailureReason,
  message: string,
  subject?: FailureSubject,
  evidence?: FailureEvidence,
): never {
  throw new WorkshopTavernTargetMaterializationError(
    field,
    reason,
    message,
    subject === undefined && evidence === undefined
      ? undefined
      : {
          ...(subject === undefined ? {} : { subject }),
          ...(evidence === undefined ? {} : { evidence }),
        },
  );
}

/** The Regex IDs a failure's evidence names, for the bounded host workload. */
export function failureEvidenceRegexIds(error: unknown): readonly string[] {
  if (!(error instanceof WorkshopTavernTargetMaterializationError)) return [];
  const evidence = error.evidence;
  if (evidence?.kind !== 'regex-identity') return [];
  return [...new Set([
    evidence.recordedRegexId,
    evidence.comparedRegexId,
    ...evidence.observed.map(({ id }) => id),
  ].filter((id): id is string => id !== null))];
}

export function isControlEntry(entry: WorkshopTavernHostWorldbookEntry): boolean {
  return controlEntryKindOf(entry.name) !== null;
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of `bytes`, as lowercase hex. */
export function sha256Hex(bytes: Uint8Array): Effect.Effect<string, unknown> {
  return Effect.tryPromise({ try: () => digestSha256(bytes), catch: (cause) => cause })
    .pipe(Effect.map((digest) => bytesToHex(new Uint8Array(digest))));
}

/**
 * SHA-256 of `value`'s canonical JSON under a fixed domain, so hashes of
 * different purposes never collide. The encoding is as large as the value, so
 * it is released as soon as the digest settles.
 */
export function domainHash(domain: string, value: unknown): Effect.Effect<string, unknown> {
  return Effect.try({
    try: () => encodeCanonicalJsonBytes({ domain, value }),
    catch: (error) => error,
  }).pipe(Effect.flatMap((bytes) => sha256Hex(bytes).pipe(
    Effect.ensuring(Effect.sync(() => { releaseOwnedBytes(bytes); })),
  )));
}

export function entryKey(
  packageId: string,
  entryId: string,
): string {
  return workshopEntryKey({ packageId, entryId });
}

function applyHashPayload(
  plan: WorkshopTavernApplyPlan,
  target: MaterializedApplyTarget,
  writtenCoreKeys: ReadonlySet<string>,
) {
  const replacements = plan.target.replacements.map(({ target, kind, declarations, contentSha256 }) => ({
    target, kind, declarations, contentSha256,
    // Package-owned writes are covered by the materialized entries.
    written: writtenCoreKeys.has(workshopEntryKey(target)),
  }));
  return {
    plan,
    target: {
      managedName: target.managedName,
      packages: target.packages,
      worldbookEntries: target.worldbookEntries,
      regexes: target.regexes.map(({ expected: _expected, ...entry }) => entry),
      scripts: target.scripts.map(({ expected: _expected, ...entry }) => entry),
      // A plan without replacements keeps the hash an earlier runtime computed.
      ...(replacements.length === 0 ? {} : { replacements }),
    },
  };
}

export function applyHash(
  plan: WorkshopTavernApplyPlan,
  target: MaterializedApplyTarget,
  writtenCoreKeys: ReadonlySet<string>,
): Effect.Effect<string, unknown> {
  return domainHash(
    SOURCE_TARGET_APPLY_HASH_DOMAIN,
    applyHashPayload(plan, target, writtenCoreKeys),
  );
}

/** Reuse a vacant preferred locator before generating a new character-scoped ID. */
export function allocateManagedId(
  kind: 'script' | 'regex',
  preferredId: string | null,
  occupied: Set<string>,
  createId: () => string,
): string {
  if (preferredId !== null && !occupied.has(preferredId)) {
    occupied.add(preferredId);
    return preferredId;
  }
  for (let attempt = 0; attempt < 32; attempt++) {
    const id = createId();
    if (!occupied.has(id)) {
      occupied.add(id);
      return id;
    }
  }
  return kind === 'script'
    ? targetMaterializationFailure('character-scripts', 'script-id-allocation-exhausted', 'Managed script identity allocation is exhausted')
    : targetMaterializationFailure('regexes', 'regex-id-allocation-exhausted', 'Managed Regex identity allocation is exhausted');
}

export function nextFreeUid(used: Set<number>, start = 0): number {
  for (let uid = start; uid <= 1_000_000; uid += 1) {
    if (!used.has(uid)) {
      used.add(uid);
      return uid;
    }
  }
  return targetMaterializationFailure(
    'worldbook',
    'worldbook-uid-exhausted',
    'Managed Worldbook has no available entry UID',
  );
}
