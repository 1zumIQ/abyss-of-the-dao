import { directoryInjectionReasons, directoryInjectionRecoveries } from '@daoyuan/card-data/directory-injection/contract';
import * as z from 'zod';

import { localPreviewRuntimeStatuses } from '@daoyuan/previewer/domain/actual-state';
import { previewVersionSchema as versionSchema } from '@daoyuan/previewer/domain/package-intent';
import type { LocalPreviewPackageProvenanceV1 } from '@daoyuan/previewer/domain/proposal';
import { localPreviewClosureBudgetNamesV1 } from '@daoyuan/previewer/domain/release-document-closure';

import {
  LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
  localPreviewReportableProfileNamesV1,
  localPreviewViewModelProfileV1,
} from './profile';
import { localPreviewViewModelNodeLabelSchemaV1 } from './shared';

// The schemas the page's message decoders share with the projection schema, which only the Worker loads.

const VIEW_MODEL_ID_MAX_LENGTH = 1_536;
const VIEW_MODEL_OWNER_ID_MAX_LENGTH = 512;

export const viewModelIdSchema = z.string().min(1).max(VIEW_MODEL_ID_MAX_LENGTH);
export const ownerIdSchema = z.string().min(1).max(VIEW_MODEL_OWNER_ID_MAX_LENGTH);
export const safeCountSchema = z.number().int().nonnegative().safe();

export function boundedArray<ItemSchema extends z.ZodType>(
  itemSchema: ItemSchema,
  maximum: number,
  label: string,
) {
  return z.unknown().superRefine((value, context) => {
    if (Array.isArray(value) && value.length > maximum) {
      context.addIssue({
        code: 'custom',
        message: `${label} cannot exceed ${maximum} items`,
      });
    }
  }).pipe(z.array(itemSchema).max(maximum));
}

/** Whether chat filters the captured card's directories, as chat itself decides it. */
export const directoryInjectionStatusSchema = z.object({
  reason: z.enum(directoryInjectionReasons).nullable(),
  recovery: z.enum(directoryInjectionRecoveries).nullable(),
  affected: z.array(z.object({ uid: safeCountSchema, title: z.string() })).max(3).readonly(),
});

export const runtimeStatusSchema = z.enum(localPreviewRuntimeStatuses);
export const nodeKindSchema = z.enum(['core', 'package']);

export function canChangeNodeMembership(
  node: Readonly<{
    kind: z.infer<typeof nodeKindSchema>;
    provenance: LocalPreviewPackageProvenanceV1 | null;
    hardExcluded: boolean;
  }>,
  membership: Readonly<{ actual: boolean; proposed: boolean }>,
): boolean {
  return node.kind === 'package' && membership.proposed && !node.hardExcluded
    && (membership.actual || node.provenance === 'user');
}

const replacementContributorSchema = z.object({
  packageId: ownerIdSchema,
  version: versionSchema,
  entryId: ownerIdSchema,
});
export const replacementPointerSchema = z.string().max(VIEW_MODEL_ID_MAX_LENGTH);
const replacementPointersSchema = boundedArray(
  z.object({
    pointer: replacementPointerSchema,
    line: z.number().int().positive().optional(),
    baseVersion: versionSchema.optional(),
    contributors: boundedArray(
      replacementContributorSchema,
      localPreviewViewModelProfileV1.replacementTargets,
      'Replacement contributors',
    ),
  }),
  LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
  'Replacement pointers',
);
export const replacementPatchFailureSchema = z.enum([
  'operation-failed', 'identity-changed', 'content-invalid', 'text-base-mismatch', 'text-alignment-limit', 'text-patch-invalid', 'text-body-changed',
]);
/**
 * Provider order follows the merge. Bodies stay in the Worker. The pointer
 * lists share a budget.
 */
export const graphReplacementTargetSchema = z.object({
  target: z.object({ packageId: ownerIdSchema, entryId: ownerIdSchema }),
  ownerNodeId: viewModelIdSchema,
  ownerLabel: localPreviewViewModelNodeLabelSchemaV1,
  kind: z.string().min(1).max(64),
  ownerVersion: versionSchema,
  rebasedFrom: boundedArray(versionSchema, localPreviewViewModelProfileV1.replacementTargets, 'Text bases').readonly().optional(),
  // Original means the last provider leaves and the published original is restored.
  status: z.enum(['merged', 'original-unavailable', 'invalid-patch', 'conflict', 'invalid-result', 'original']),
  change: z.enum(['added', 'changed', 'preserved', 'removed']),
  declarations: boundedArray(
    z.object({
      packageId: ownerIdSchema,
      nodeId: viewModelIdSchema,
      version: versionSchema,
      entryId: ownerIdSchema,
      label: localPreviewViewModelNodeLabelSchemaV1,
    }),
    localPreviewViewModelProfileV1.replacementTargets,
    'Replacement declarations',
  ),
  changes: replacementPointersSchema,
  conflicts: replacementPointersSchema,
  invalidPatches: boundedArray(
    replacementContributorSchema.extend({
      reason: replacementPatchFailureSchema,
      /** The authoring version a text failure concerns. */
      baseVersion: versionSchema.optional(),
      pointer: replacementPointerSchema.nullable(),
    }),
    LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
    'Invalid replacement patches',
  ),
  // A null observation means the target was not observed.
  observation: z.enum(['expected', 'differs', 'unverified', 'owner-changed']).nullable(),
  restorePending: z.boolean(),
  canRestore: z.boolean(),
}).superRefine((target, context) => {
  if ((target.change === 'removed') !== (target.status === 'original')) {
    context.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'Only a target without providers returns to its original',
    });
  }
  // A script can match the installed behavior and still have runtime data to reset.
  const resettableScript = target.kind === 'script' && target.observation === 'expected';
  if (target.canRestore && (target.restorePending || (target.observation !== 'differs' && !resettableScript))) {
    context.addIssue({
      code: 'custom',
      path: ['canRestore'],
      message: 'Restoring requires a local edit or script state and no pending restore',
    });
  }
});
/**
 * A client profile limit that a check actually reached: the closed dimension
 * name plus the numbers, so the UI can name the budget it exceeded. Only
 * dimensions that own a live assertion appear here; the remaining profile
 * entries are schema backstops and truncation limits behind them.
 */
export const localPreviewProfileViolationSchemaV1 = z.strictObject({
  budget: z.enum([
    ...localPreviewClosureBudgetNamesV1,
    ...localPreviewReportableProfileNamesV1,
  ]),
  actual: safeCountSchema,
  limit: safeCountSchema,
});

export type LocalPreviewProfileViolationV1 = z.infer<
  typeof localPreviewProfileViolationSchemaV1
>;
