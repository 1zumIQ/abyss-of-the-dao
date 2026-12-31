import {
  WORKSHOP_TAVERN_MAINTENANCE_LIMITS,
  workshopTavernOwnerConcernsCurrentCard,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
  type WorkshopTavernMaintenanceRepairOperationV1,
  type WorkshopTavernMaintenanceRepairV1,
  type WorkshopTavernResetSummary,
} from '@daoyuan/domain/tavern';

/**
 * The current card's repairs, decided from one inspection. The host checks
 * every repair set that touches the current card against a postcondition:
 * at most one bound installation, no unbound claim of the card (valid or
 * damaged) and no unusable Workshop link. Each option here is therefore a
 * complete set, never one record's repair alone.
 */
export type WorkshopDoctorOption = Readonly<{
  /** `remove-links`: only stray links; `reconnect`: link the one claimant back; `keep`: one of several claimants. */
  kind: 'remove-links' | 'reconnect' | 'keep';
  /** The claimant this option keeps, if any. */
  keep: WorkshopTavernInstallationRecordV1 | null;
  /** Null when a needed repair is not offered or the set exceeds the plan limit. */
  repairs: readonly WorkshopTavernMaintenanceRepairV1[] | null;
}>;

export type WorkshopDoctorModel = Readonly<{
  /** Every candidate was read and no repair is needed for the current card. */
  healthy: boolean;
  /** Affected records on this card, shared by the summary and the repair badge. */
  problemCount: number;
  /** Valid installations whose Binding claims the current card. */
  claimants: readonly WorkshopTavernInstallationRecordV1[];
  /** The card's links to Workshop books it cannot use: missing, unreadable, invalid or someone else's. */
  strayLinks: readonly WorkshopTavernInstallationRecordV1[];
  /**
   * Damaged books whose Binding still claims the current card, linked or not.
   * Every repair set releases them: the host counts any claim of the card.
   */
  brokenClaims: readonly WorkshopTavernInstallationRecordV1[];
  /** Current-card problems with no repair offered here, such as a primary Worldbook link. */
  unrepairable: readonly WorkshopTavernInstallationRecordV1[];
  /**
   * Unreadable Workshop books the card does not link. Any of them may claim
   * the card, so its ownership check is incomplete and reading the character
   * fails until they can be read; no repair is offered for them.
   */
  unchecked: readonly WorkshopTavernInstallationRecordV1[];
  options: readonly WorkshopDoctorOption[];
  /** Books the host allows deleting. */
  deletable: readonly Readonly<{
    record: WorkshopTavernInstallationRecordV1;
    repairs: readonly WorkshopTavernMaintenanceRepairV1[] | null;
  }>[];
}>;

type CurrentCardProblems = Pick<WorkshopDoctorModel, 'claimants' | 'strayLinks' | 'brokenClaims'>;

const REPAIR_OPERATIONS: ReadonlySet<string> = new Set<WorkshopTavernMaintenanceRepairOperationV1>([
  'bind',
  'unbind',
  'detach',
]);

function isClaimant(record: WorkshopTavernInstallationRecordV1): boolean {
  return record.owner.relation === 'current' && record.status !== 'dangling' && record.status !== 'invalid';
}

function isBrokenClaim(record: WorkshopTavernInstallationRecordV1): boolean {
  return record.owner.relation === 'current' && record.status === 'invalid';
}

/**
 * A lone claimant the card links is its installation. Another card also
 * linking it makes it `ambiguous` for that card only: the host's
 * postcondition reads just the current card's links and claims.
 */
function isSettled(record: WorkshopTavernInstallationRecordV1): boolean {
  return record.owner.linkedByCurrentCard
    && !record.reasons.includes('multiple-candidates')
    && (record.status === 'bound' || record.status === 'ambiguous');
}

/** An unrepairable record no kept claimant can settle: a link or a damaged claim. */
function blocksEverySet(record: WorkshopTavernInstallationRecordV1): boolean {
  return !isClaimant(record);
}

export type WorkshopResetPreview = Readonly<{
  deleted: readonly WorkshopTavernInstallationRecordV1[];
  /** Books some supported host deletes and another keeps; empty once a plan is prepared. */
  possible: readonly WorkshopTavernInstallationRecordV1[];
  kept: readonly WorkshopTavernInstallationRecordV1[];
}>;

/**
 * What a reset of the current card does with its worldbooks. The prepared plan decides. Before it exists, this claims
 * only what every supported host does: hosts older than the all-cards rule also delete a book that one other card
 * links, or whose other links could not be read.
 */
export function presentWorkshopReset(
  inspection: WorkshopTavernInstallationInspectionV1,
  plan: Pick<WorkshopTavernResetSummary, 'worldbookNames'> | null,
): WorkshopResetPreview {
  if (plan !== null) {
    const names = new Set(plan.worldbookNames);
    return {
      deleted: inspection.records.filter(({ worldbookName }) => names.has(worldbookName)),
      possible: [],
      kept: inspection.records.filter(({ owner, worldbookName }) => (
        workshopTavernOwnerConcernsCurrentCard(owner) && !names.has(worldbookName)
      )),
    };
  }
  const deleted: WorkshopTavernInstallationRecordV1[] = [];
  const possible: WorkshopTavernInstallationRecordV1[] = [];
  const kept: WorkshopTavernInstallationRecordV1[] = [];
  for (const record of inspection.records) {
    const { status, owner } = record;
    if (!workshopTavernOwnerConcernsCurrentCard(owner)) continue;
    if (status === 'dangling' || status === 'unreadable' || owner.linkingCardCount > 1) kept.push(record);
    else if (
      inspection.coverage.characterLinks === 'all-cards'
      && owner.linkingCardCount === (owner.linkedByCurrentCard ? 1 : 0)
    ) deleted.push(record);
    else possible.push(record);
  }
  return { deleted, possible, kept };
}

function offers(
  record: WorkshopTavernInstallationRecordV1,
  op: WorkshopTavernMaintenanceRepairOperationV1,
): boolean {
  return record.actions.includes(op);
}

/**
 * Completes the current card around one kept claimant (or none): bind the
 * kept one when the card does not link it, release every other claimant and
 * every broken claim, and unlink every stray link. The deleted record already has its repair.
 */
function completeRepairs(
  keep: WorkshopTavernInstallationRecordV1 | null,
  problems: CurrentCardProblems,
  excludedHandle?: string,
): WorkshopTavernMaintenanceRepairV1[] | null {
  const repairs: WorkshopTavernMaintenanceRepairV1[] = [];
  for (const claimant of problems.claimants) {
    if (claimant.handle === excludedHandle) continue;
    if (claimant.handle === keep?.handle) {
      if (claimant.owner.linkedByCurrentCard) continue;
      if (!offers(claimant, 'bind')) return null;
      repairs.push({ op: 'bind', handle: claimant.handle });
      continue;
    }
    if (!offers(claimant, 'detach')) return null;
    repairs.push({ op: 'detach', handle: claimant.handle });
  }
  for (const claim of problems.brokenClaims) {
    if (claim.handle === excludedHandle) continue;
    repairs.push({ op: 'detach', handle: claim.handle });
  }
  for (const link of problems.strayLinks) {
    if (link.handle === excludedHandle) continue;
    repairs.push({ op: 'unbind', handle: link.handle });
  }
  return repairs;
}

function bounded(
  repairs: WorkshopTavernMaintenanceRepairV1[] | null,
): readonly WorkshopTavernMaintenanceRepairV1[] | null {
  return repairs === null
    || repairs.length === 0
    || repairs.length > WORKSHOP_TAVERN_MAINTENANCE_LIMITS.repairs
    ? null
    : Object.freeze(repairs.map((repair) => Object.freeze(repair)));
}

export function buildWorkshopDoctorModel(
  inspection: WorkshopTavernInstallationInspectionV1,
): WorkshopDoctorModel {
  const { records } = inspection;
  const claimants = records.filter(isClaimant);
  const strayLinks = records.filter((record) => (
    record.owner.linkedByCurrentCard && !isClaimant(record) && !isBrokenClaim(record) && offers(record, 'unbind')
  ));
  const brokenClaims = records.filter((record) => isBrokenClaim(record) && offers(record, 'detach'));
  const unrepairable: WorkshopTavernInstallationRecordV1[] = [];
  const unchecked: WorkshopTavernInstallationRecordV1[] = [];
  let problemCount = 0;
  for (const record of records) {
    if (!workshopTavernOwnerConcernsCurrentCard(record.owner)) {
      if (record.status === 'unreadable') unchecked.push(record);
      continue;
    }
    if (record.status === 'bound') continue;
    problemCount++;
    if (!isSettled(record) && !record.actions.some((action) => REPAIR_OPERATIONS.has(action))) {
      unrepairable.push(record);
    }
  }
  const problems = { claimants, strayLinks, brokenClaims, unrepairable };
  const claimantsSettled = claimants.length === 0 || (claimants.length === 1 && isSettled(claimants[0]!));
  const unlinkedOrReleased = strayLinks.length > 0 || brokenClaims.length > 0;
  const healthy = claimantsSettled && !unlinkedOrReleased && unrepairable.length === 0 && unchecked.length === 0;

  // The host refuses every set that leaves an unrepairable problem on the
  // card; an unrepairable claimant only rules out the sets that release it.
  const blocked = unrepairable.some(blocksEverySet);
  const complete = (keep: WorkshopTavernInstallationRecordV1 | null) => (
    blocked ? null : bounded(completeRepairs(keep, problems))
  );
  const options: WorkshopDoctorOption[] = [];
  if (claimants.length === 0 && unlinkedOrReleased) {
    options.push({ kind: 'remove-links', keep: null, repairs: complete(null) });
  } else if (claimants.length === 1 && (!claimantsSettled || unlinkedOrReleased)) {
    const keep = claimants[0]!;
    options.push({
      kind: keep.owner.linkedByCurrentCard ? 'remove-links' : 'reconnect',
      keep,
      repairs: complete(keep),
    });
  } else if (claimants.length > 1) {
    for (const keep of claimants) {
      options.push({ kind: 'keep', keep, repairs: complete(keep) });
    }
  }

  return Object.freeze({
    healthy,
    problemCount: healthy ? 0 : problemCount,
    claimants: Object.freeze(claimants),
    strayLinks: Object.freeze(strayLinks),
    brokenClaims: Object.freeze(brokenClaims),
    unrepairable: Object.freeze(unrepairable),
    unchecked: Object.freeze(unchecked),
    options: Object.freeze(options.map((option) => Object.freeze(option))),
    deletable: Object.freeze(records.filter((record) => offers(record, 'delete')).map((record) => ({
      record,
      repairs: deleteRepairs(problems, record),
    }))),
  });
}

/**
 * Deleting a book the current card links also unlinks it, so that set must
 * complete the current card like any other repair: the one remaining
 * claimant is kept and every other stray link removed. Null when the delete
 * is not offered, when another problem of the card cannot be repaired here,
 * or when several claimants remain and the user must choose which to keep
 * first. A book the card does not link is deleted alone.
 */
function deleteRepairs(
  model: CurrentCardProblems & Pick<WorkshopDoctorModel, 'unrepairable'>,
  target: WorkshopTavernInstallationRecordV1,
): readonly WorkshopTavernMaintenanceRepairV1[] | null {
  const { handle } = target;
  const deletion: WorkshopTavernMaintenanceRepairV1 = { op: 'delete', handle };
  if (!target.owner.linkedByCurrentCard) return bounded([deletion]);
  if (model.claimants.length > 2) return null;
  const remaining = model.claimants.filter((record) => record.handle !== handle);
  if (
    remaining.length > 1
    || model.unrepairable.some((record) => record.handle !== handle && blocksEverySet(record))
  ) return null;
  const completion = completeRepairs(remaining[0] ?? null, model, handle);
  return completion === null ? null : bounded([deletion, ...completion]);
}
