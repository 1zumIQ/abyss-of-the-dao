/**
 * Every check that can reject a Tavern apply plan in the Worker. Each known
 * rejection keeps its own reason so the verdict, Worker replies and copied
 * error codes never collapse different failures into one.
 */
export const workshopTavernApplyPlanFailureReasonsV1 = [
  'card-recognition-invalid',
  'proposal-plan-invalid',
  'package-plan-invalid',
  'builtin-regex-change-invalid',
  'primary-switch-change-invalid',
  'plan-contract-invalid',
  'package-target-unresolved',
  'target-release-evidence-incomplete',
  'installed-package-ambiguous',
  'physical-release-ambiguous',
  'physical-inventory-ambiguous',
  'physical-inventory-not-recoverable',
  'package-body-state-unavailable',
  'package-body-intent-mismatch',
  'target-entry-incomplete',
  'target-inventory-mismatch',
  'installed-inventory-mismatch',
  'preserved-entry-not-physical',
  'preserved-regex-id-mismatch',
  'removal-target-not-ledger-bound',
  'retained-package-source-mismatch',
  'retained-package-evidence-unavailable',
  'release-evidence-unavailable',
  'release-document-unavailable',
  'release-identity-conflict',
  'regex-ownership-ambiguous',
  'regex-locator-unavailable',
  'regex-identity-contradictory',
  'source-evidence-unavailable',
  'withdrawn-source-inventory-mismatch',
  'withdrawn-source-not-ledger-covered',
  'source-marker-inventory-invalid',
  'unmanaged-source-unverifiable',
  'unmanaged-source-evidence-missing',
  'unmanaged-source-entry-unsigned',
  'unmanaged-source-entry-not-signed',
  'source-entry-inventory-incomplete',
  'source-entry-ambiguous',
  'source-entry-switch-unavailable',
  'unrecorded-regex-evidence-missing',
  'unrecorded-regex-not-signed',
] as const;

export type WorkshopTavernApplyPlanFailureReasonV1 =
  typeof workshopTavernApplyPlanFailureReasonsV1[number];

/** One rejected plan check and the package entry it concerns, when known. */
export type LocalPreviewTavernApplyRejectionV1 = Readonly<{
  reason: WorkshopTavernApplyPlanFailureReasonV1;
  packageId: string | null;
  entryId: string | null;
}>;

/** The stable error code shown in the verdict and in copied diagnostics. */
export function workshopTavernApplyPlanErrorCodeV1(
  reason: WorkshopTavernApplyPlanFailureReasonV1,
): string {
  return `WORKSHOP_TAVERN_APPLY_PLAN_${reason.toUpperCase().replaceAll('-', '_')}`;
}
