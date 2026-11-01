import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/rules/tavern-projection';
import {
  workshopTavernObservedRegexSchemaV1,
  type WorkshopTavernObservedRegexV1,
} from '@daoyuan/domain/tavern';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import type { InstalledPackageRecognitionV1 } from '@daoyuan/previewer/domain/installed-package-recognition';
import {
  capturedHostPositionsV1,
  type LocalSnapshotV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import { ledgerRegexEntry, signedRegexBody } from '../domain/kinds';
import type { HydratedReleaseDocumentClosureV1 } from '@daoyuan/previewer/domain/release-document-closure';
import {
  WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT,
  WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT,
  boundedWorkshopTavernEvidenceId,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
  type WorkshopTavernApplyRegexObservationV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

type RegexIdentityEvidence = Extract<
  WorkshopTavernApplyPlanFailureEvidenceV1,
  { kind: 'regex-identity' }
>;
type EntryInventoryEvidence = Extract<
  WorkshopTavernApplyPlanFailureEvidenceV1,
  { kind: 'entry-inventory' }
>;
type InputUnavailableEvidence = Extract<
  WorkshopTavernApplyPlanFailureEvidenceV1,
  { kind: 'input-unavailable' }
>;
type CapturedState = RegexIdentityEvidence['capture'];
type EvidenceRelease = RegexIdentityEvidence['release'];

/** The captured state a check read: what each piece of evidence describes. */
type EvidenceInput = Readonly<{
  snapshot: LocalSnapshotV1;
  recognition: InstalledPackageRecognitionV1 | null;
  evidenceClosure: HydratedReleaseDocumentClosureV1 | null;
}>;

function limited<Value>(values: readonly Value[], limit: number): Readonly<{
  items: Value[];
  omitted: number;
}> {
  return {
    items: values.slice(0, limit),
    omitted: Math.max(0, values.length - limit),
  };
}

function boundedRelease(release: Readonly<{
  packageId: string;
  version: string;
  artifactSha256: string | null;
}>): EvidenceRelease {
  return {
    packageId: boundedWorkshopTavernEvidenceId(release.packageId),
    version: boundedWorkshopTavernEvidenceId(release.version),
    artifactSha256: release.artifactSha256,
  };
}

/** The snapshot and Ledger identity the failed check was evaluated against. */
function capturedTavernApplyState(snapshot: LocalSnapshotV1): CapturedState | null {
  const tavern = snapshot.tavern;
  if (tavern === null) return null;
  return {
    snapshotId: boundedWorkshopTavernEvidenceId(tavern.snapshotId),
    installation: tavern.installation === null
      ? null
      : {
          installationId: tavern.installation.installationId,
          revision: tavern.installation.revision,
        },
  };
}

function characterRegexClaims(
  recognition: InstalledPackageRecognitionV1 | null,
): ReadonlyMap<number, readonly Readonly<{ packageId: string; entryId: string }>[]> {
  const claims = new Map<number, Readonly<{ packageId: string; entryId: string }>[]>();
  for (const release of recognition?.releases ?? []) {
    for (const entry of release.entries) {
      for (const source of entry.sources) {
        if (source.kind !== 'regex') continue;
        const current = claims.get(source.sourceIndex) ?? [];
        current.push({
          packageId: boundedWorkshopTavernEvidenceId(release.packageId),
          entryId: boundedWorkshopTavernEvidenceId(entry.entryId),
        });
        claims.set(source.sourceIndex, current);
      }
    }
  }
  return claims;
}

function observation(
  scope: WorkshopTavernApplyRegexObservationV1['scope'],
  position: number,
  regexId: string | null,
  claims: readonly Readonly<{ packageId: string; entryId: string }>[] = [],
): WorkshopTavernApplyRegexObservationV1 {
  const bounded = limited(claims, WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT);
  return {
    scope,
    position,
    regexId: regexId === null ? null : boundedWorkshopTavernEvidenceId(regexId),
    claims: bounded.items,
    omittedClaimCount: bounded.omitted,
  };
}

/** Where each captured character Regex sits among the character's stored Regex. */
function characterHostPositions(snapshot: LocalSnapshotV1): readonly number[] {
  return capturedHostPositionsV1(
    snapshot.projection.regexes.length,
    snapshot.tavern?.unusableItems ?? [],
    'characterRegexes',
  );
}

/**
 * Every captured Regex, in every scope, that carries the given ID. Scopes are
 * kept apart so equal labels or IDs in global or preset Regexes are not read as
 * the character Regex the Ledger records.
 */
function regexIdObservations(
  input: EvidenceInput,
  regexId: string,
  claims: ReturnType<typeof characterRegexClaims>,
): WorkshopTavernApplyRegexObservationV1[] {
  const found: WorkshopTavernApplyRegexObservationV1[] = [];
  const positions = characterHostPositions(input.snapshot);
  input.snapshot.projection.regexes.forEach((regex, index) => {
    if (regex.locator?.sourceId === regexId) {
      found.push(observation('character', positions[index]!, regexId, claims.get(index)));
    }
  });
  for (const external of input.snapshot.externalRegexes) {
    if (external.id === regexId) {
      found.push(observation(external.scope, external.position, regexId));
    }
  }
  return found;
}

function signedRegexDefinition(
  closure: HydratedReleaseDocumentClosureV1 | null,
  packageId: string,
  version: string,
  entryId: string,
) {
  const definition = closure?.releases.find((release) => (
    release.packageId === packageId && release.version === version
  ))?.document.entries[entryId];
  return signedRegexBody(definition);
}

/** The captured character Regex at one position, as the stand-in rule observes it. */
function observedCharacterRegex(
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
): WorkshopTavernObservedRegexV1 | null {
  const projection = snapshot.projection.regexes[sourceIndex];
  if (
    !projection?.locator
    || projection.enabled === null
    || projection.contentIdentity.kind !== 'tavern-observable'
    || projection.contentIdentity.value.kind !== 'regex'
  ) return null;
  return {
    id: projection.locator.sourceId,
    scriptName: projection.locator.sourceName,
    enabled: projection.enabled,
    ...projection.contentIdentity.value.content,
  };
}

/**
 * Compares one captured Regex with the signed body under its own ID, switch and
 * name, naming each differing field. Lengths are never a stand-in for equality.
 */
function signedContentComparison(
  candidate: WorkshopTavernObservedRegexV1 | null,
  signed: ReturnType<typeof signedRegexDefinition>,
): RegexIdentityEvidence['signedContent'] {
  if (candidate === null || signed === null) {
    return { status: 'unavailable', differingFields: [] };
  }
  let expected: Readonly<Record<string, unknown>>;
  try {
    expected = workshopTavernObservedRegexSchemaV1.parse(projectWorkshopDymodRegexToTavernV2(
      signed,
      candidate.scriptName,
      candidate.id,
      candidate.enabled,
    ));
  } catch {
    return { status: 'unavailable', differingFields: [] };
  }
  const observed: Readonly<Record<string, unknown>> = candidate;
  const fields = [...new Set([...Object.keys(expected), ...Object.keys(observed)])]
    .filter((field) => !canonicalJsonEquals(expected[field] ?? null, observed[field] ?? null))
    .sort();
  const bounded = limited(fields.map((field) => field.slice(0, 64)), WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT);
  return {
    status: fields.length === 0 ? 'matches' : 'differs',
    differingFields: bounded.items,
  };
}

/**
 * Explains one rejected Regex identity check with both compared operands: the
 * Ledger's recorded ID and the captured Regex(es) the entry claims, plus where
 * else the recorded ID appears. The failed entry is always present, whatever
 * a general workload sample would have kept.
 */
export function workshopTavernRegexIdentityEvidence(
  input: EvidenceInput,
  check: Readonly<{
    basis: RegexIdentityEvidence['basis'];
    release: Readonly<{ packageId: string; version: string; artifactSha256: string | null }>;
    entryId: string;
    candidateSourceIndexes: readonly number[];
    standInRejection?: NonNullable<RegexIdentityEvidence['standInRejection']>;
  }>,
): RegexIdentityEvidence | undefined {
  const capture = capturedTavernApplyState(input.snapshot);
  if (capture === null) return undefined;
  const installation = input.snapshot.tavern?.installation ?? null;
  const ledgerPackage = installation?.packages.find(
    ({ packageId }) => packageId === check.release.packageId,
  );
  const ledgerEntry = ledgerPackage?.entries.find(
    ({ entryId }) => entryId === check.entryId,
  );
  const recordedRegexId = ledgerRegexEntry(ledgerEntry)?.regexId ?? null;
  const signedDefinition = signedRegexDefinition(
    input.evidenceClosure,
    check.release.packageId,
    check.release.version,
    check.entryId,
  );
  const signed = signedDefinition?.id ?? null;
  const claims = characterRegexClaims(input.recognition);
  const positions = characterHostPositions(input.snapshot);
  const candidates = limited(
    check.candidateSourceIndexes.map((index) => observation(
      'character',
      positions[index]!,
      input.snapshot.projection.regexes[index]?.locator?.sourceId ?? null,
      claims.get(index),
    )),
    WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT,
  );
  const recorded = limited(
    recordedRegexId === null ? [] : regexIdObservations(input, recordedRegexId, claims),
    WORKSHOP_TAVERN_APPLY_EVIDENCE_ITEM_LIMIT,
  );
  return {
    kind: 'regex-identity',
    basis: check.basis,
    scope: 'character',
    release: boundedRelease(check.release),
    entryId: boundedWorkshopTavernEvidenceId(check.entryId),
    capture,
    ledger: {
      status: installation === null
        ? 'no-installation'
        : ledgerPackage === undefined
          ? 'package-not-recorded'
          : recordedRegexId === null ? 'entry-not-recorded' : 'recorded',
      version: ledgerPackage === undefined
        ? null
        : boundedWorkshopTavernEvidenceId(ledgerPackage.version),
      regexId: recordedRegexId,
    },
    signedRegexId: signed,
    ledgerAssignment: recordedRegexId === null || signed === null
      ? 'unknown'
      : recordedRegexId === signed ? 'signed-id' : 'reassigned-at-installation',
    candidates: candidates.items,
    omittedCandidateCount: candidates.omitted,
    signedContent: check.candidateSourceIndexes.length === 1
      ? signedContentComparison(
          observedCharacterRegex(input.snapshot, check.candidateSourceIndexes[0]!),
          signedDefinition,
        )
      : null,
    standInRejection: check.standInRejection ?? null,
    recordedIdObservations: recorded.items,
    omittedRecordedIdObservationCount: recorded.omitted,
  };
}

type InventoryEntryKind = EntryInventoryEvidence['kindMismatches'][number]['expectedKind'];
/** An inventory member: its entry ID, with its kind when the inventory records one. */
type InventoryMember = string | Readonly<{ entryId: string; kind: InventoryEntryKind }>;

function memberId(member: InventoryMember): string {
  return typeof member === 'string' ? member : member.entryId;
}

/**
 * Entries both inventories hold under different kinds, so an inventory that
 * differs only by kind is still explained entry by entry.
 */
function kindMismatches(
  expected: readonly InventoryMember[],
  observed: readonly InventoryMember[],
): EntryInventoryEvidence['kindMismatches'] {
  const expectedKinds = new Map<string, InventoryEntryKind>();
  for (const member of expected) {
    if (typeof member !== 'string' && !expectedKinds.has(member.entryId)) {
      expectedKinds.set(member.entryId, member.kind);
    }
  }
  const found: EntryInventoryEvidence['kindMismatches'][number][] = [];
  const reported = new Set<string>();
  for (const member of observed) {
    if (typeof member === 'string' || reported.has(member.entryId)) continue;
    const expectedKind = expectedKinds.get(member.entryId);
    if (expectedKind === undefined || expectedKind === member.kind) continue;
    reported.add(member.entryId);
    found.push({
      entryId: boundedWorkshopTavernEvidenceId(member.entryId),
      expectedKind,
      observedKind: member.kind,
    });
  }
  return found;
}

/**
 * States how an observed entry inventory differs from the expected one, by
 * entry ID, kind and order, or returns undefined when the members show no
 * difference, rather than presenting equal counts as the explanation.
 */
export function workshopTavernEntryInventoryEvidence(
  snapshot: LocalSnapshotV1,
  check: Readonly<{
    comparison: EntryInventoryEvidence['comparison'];
    release: Readonly<{ packageId: string; version: string; artifactSha256: string | null }>;
    expected: readonly InventoryMember[];
    observed: readonly InventoryMember[];
    ordered: boolean;
  }>,
): EntryInventoryEvidence | undefined {
  const capture = capturedTavernApplyState(snapshot);
  if (capture === null) return undefined;
  const expectedIds = check.expected.map(memberId);
  const observedIds = check.observed.map(memberId);
  const expected = new Set(expectedIds);
  const observed = new Set(observedIds);
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const entryId of observedIds) {
    if (seen.has(entryId)) duplicates.add(entryId);
    seen.add(entryId);
  }
  const ids = (values: Iterable<string>) => limited(
    [...values].map(boundedWorkshopTavernEvidenceId),
    WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT,
  );
  const missing = ids([...expected].filter((entryId) => !observed.has(entryId)));
  const unexpected = ids([...observed].filter((entryId) => !expected.has(entryId)));
  const duplicate = ids(duplicates);
  const kinds = limited(kindMismatches(check.expected, check.observed), WORKSHOP_TAVERN_APPLY_EVIDENCE_ENTRY_LIMIT);
  const sameMembers = missing.items.length + unexpected.items.length + duplicate.items.length === 0;
  const orderDiffers = check.ordered
    && sameMembers
    && expectedIds.length === observedIds.length
    && expectedIds.some((entryId, index) => observedIds[index] !== entryId);
  if (
    sameMembers
    && kinds.items.length === 0
    && !orderDiffers
    && expectedIds.length === observedIds.length
  ) {
    return undefined;
  }
  return {
    kind: 'entry-inventory',
    comparison: check.comparison,
    release: boundedRelease(check.release),
    capture,
    expectedCount: expectedIds.length,
    observedCount: observedIds.length,
    missingEntryIds: missing.items,
    omittedMissingCount: missing.omitted,
    unexpectedEntryIds: unexpected.items,
    omittedUnexpectedCount: unexpected.omitted,
    duplicateEntryIds: duplicate.items,
    omittedDuplicateCount: duplicate.omitted,
    kindMismatches: kinds.items,
    omittedKindMismatchCount: kinds.omitted,
    orderDiffers,
  };
}

/** Names the inputs a check needed but never obtained, as distinct from empty ones. */
export function workshopTavernUnavailableInputEvidence(
  snapshot: LocalSnapshotV1 | null,
  missing: readonly InputUnavailableEvidence['missing'][number][],
): InputUnavailableEvidence | undefined {
  if (missing.length === 0) return undefined;
  return {
    kind: 'input-unavailable',
    missing: [...new Set(missing)],
    capture: snapshot === null ? null : capturedTavernApplyState(snapshot),
  };
}
