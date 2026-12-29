/**
 * In-place entry replacement: JSON and signed text patches declared against
 * one existing built-in or package entry, and the rules that merge every
 * selected patch of one target into its single expected content. Preview,
 * Tavern preflight, restoration and review all derive content through this
 * module, so the same verified releases always yield the same result.
 */
export {
  DAOYUAN_CORE_ID,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  workshopEntryPatchToolOperationSchema,
  workshopBuiltinEntryIdKind,
  workshopEntryPatchSchema,
  workshopDraftEntryPatchSchema,
  workshopEntryEdits,
  workshopDraftEntryEdits,
  workshopReplacementDocument,
  workshopTextBaseReleases,
  workshopTextPatchSchema,
  type WorkshopEntryEdits,
  type WorkshopTextPatch,
  workshopEntryPatchTargetKey,
  replacementTargetsToRestore,
  sameReplacementIdentity,
  findReplacementMismatch,
  type ReplacementIdentity,
  workshopEntryPatchTargetSchema,
  type WorkshopEntryPatch,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from './contracts';
export {
  evaluateWorkshopEntryPatch,
  workshopEntryContentIssues,
  workshopEntryPatchFailurePointer,
  workshopEntryPatchFailureLocation,
  workshopEntryIdentityIssues,
  workshopEntryPatchSlotsEqual,
  type WorkshopEntryPatchEvaluation,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchIssue,
} from './apply';
export {
  createWorkshopEntryPatchBinder,
  missingReplacementProvider,
  workshopEntryPatchDeclarationRef,
  compareWorkshopEntryPatchDeclarations,
  createWorkshopEntryPatchMerger,
  mergeEvaluatedEntryPatches,
  WORKSHOP_ENTRY_APPENDABLE_POINTERS,
  type WorkshopEntryMergeConflict,
  type WorkshopEntryMergedChange,
  type WorkshopEntryMergeResult,
  type WorkshopEntryPatchDeclaration,
} from './merge';
export { inspectWorkshopTextPatch, readTextHunks, workshopTextBaseVersion, workshopTextBody, workshopTextHash, WORKSHOP_TEXT_PATH, TEXT_POINTER as WORKSHOP_TEXT_POINTER, type TextEdit } from './text';
export { generateWorkshopEntryPatch, generateWorkshopEntryEdits } from './generate';
