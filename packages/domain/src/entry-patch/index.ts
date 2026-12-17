/**
 * In-place entry replacement: RFC 6902 patches that a package declares against
 * one existing built-in or package entry, and the rules that merge every
 * selected patch of one target into its single expected content. Preview,
 * Tavern preflight, restoration and review all derive content through this
 * module, so the same verified releases always yield the same result.
 */
export {
  DAOYUAN_CORE_ID,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  formatWorkshopEntryPatchPointer,
  parseWorkshopEntryPatchPointer,
  workshopEntryPatchOperationSchema,
  workshopEntryPatchToolOperationSchema,
  workshopBuiltinEntryIdKind,
  workshopEntryPatchSchema,
  workshopEntryPatchTargetKey,
  replacementTargetsToRestore,
  workshopEntryPatchTargetSchema,
  type WorkshopEntryPatch,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from './contracts';
export {
  evaluateWorkshopEntryPatch,
  readWorkshopEntryPatchSlot,
  workshopEntryContentIssues,
  workshopEntryPatchFailurePointer,
  workshopEntryIdentityIssues,
  workshopEntryPatchSlotsEqual,
  WORKSHOP_ENTRY_PATCH_MISSING,
  type WorkshopEntryPatchEvaluation,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchIssue,
  type WorkshopEntryPatchSlot,
} from './apply';
export {
  bindWorkshopEntryPatches,
  compareWorkshopEntryPatchDeclarations,
  mergeWorkshopEntryPatches,
  mergeEvaluatedEntryPatches,
  WORKSHOP_ENTRY_APPENDABLE_POINTERS,
  type WorkshopEntryMergeConflict,
  type WorkshopEntryMergedChange,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchDeclaration,
} from './merge';
export { generateWorkshopEntryPatch } from './generate';
