import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  draftStylePathSchemaV1,
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
  type ReadonlyAuthoringDraftDataV1,
} from '@/modules/content/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  workshopDraftIdSchema,
} from './contracts';

const draftSectionMutationAddressSchemaV1 = z.object({
  draftId: workshopDraftIdSchema,
  expectedRevision: z.number().int().nonnegative().safe(),
});

export const updateDraftBasicCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftSectionMutationAddressSchemaV1.extend({
    version: normalizedTextSchema,
    displayName: packageTitleInputSchema,
    summary: packageSummaryInputSchema,
  }),
);

export const updateDraftRelationsCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftSectionMutationAddressSchemaV1.extend({
    dependencies: z.record(labelSchema, normalizedTextSchema),
    conflicts: z.record(labelSchema, normalizedTextSchema),
  }),
);

export const updateDraftReadmeCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftSectionMutationAddressSchemaV1.extend({
    readme: normalizedTextSchema.nullable(),
  }),
);

const draftStyleMutationAddressSchemaV1 = draftSectionMutationAddressSchemaV1.extend({
  path: draftStylePathSchemaV1,
});

export const createDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftStyleMutationAddressSchemaV1.extend({ content: normalizedTextSchema }),
);

export const updateDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftStyleMutationAddressSchemaV1.extend({ content: normalizedTextSchema }),
);

export const deleteDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftStyleMutationAddressSchemaV1,
);

export const reorderDraftStylesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftSectionMutationAddressSchemaV1.extend({
    styleOrder: z.array(draftStylePathSchemaV1),
  }),
);

export type UpdateDraftBasicCommandV1 = z.infer<typeof updateDraftBasicCommandSchemaV1>;
export type UpdateDraftRelationsCommandV1 = z.infer<
  typeof updateDraftRelationsCommandSchemaV1
>;
export type UpdateDraftReadmeCommandV1 = z.infer<typeof updateDraftReadmeCommandSchemaV1>;
export type CreateDraftStyleCommandV1 = z.infer<typeof createDraftStyleCommandSchemaV1>;
export type UpdateDraftStyleCommandV1 = z.infer<typeof updateDraftStyleCommandSchemaV1>;
export type DeleteDraftStyleCommandV1 = z.infer<typeof deleteDraftStyleCommandSchemaV1>;
export type ReorderDraftStylesCommandV1 = z.infer<typeof reorderDraftStylesCommandSchemaV1>;

export function updateDraftBasic(
  current: ReadonlyAuthoringDraftDataV1,
  basic: Readonly<{ version: string; displayName: string; summary: string }>,
): ReadonlyAuthoringDraftDataV1 {
  return {
    ...current,
    version: basic.version,
    displayName: basic.displayName,
    summary: basic.summary,
  };
}

export function updateDraftRelations(
  current: ReadonlyAuthoringDraftDataV1,
  relations: Readonly<{
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>,
): ReadonlyAuthoringDraftDataV1 {
  return {
    ...current,
    dependencies: { ...relations.dependencies },
    conflicts: { ...relations.conflicts },
  };
}

export function updateDraftReadme(
  current: ReadonlyAuthoringDraftDataV1,
  readme: string | null,
): ReadonlyAuthoringDraftDataV1 {
  return { ...current, readme };
}

export function createDraftStyle(
  current: ReadonlyAuthoringDraftDataV1,
  path: string,
  content: string,
): ReadonlyAuthoringDraftDataV1 {
  if (path in current.styles) {
    throw new WorkshopAuthoringError(
      'STYLE_PATH_CONFLICT',
      'The Draft style path is already in use',
    );
  }
  return {
    ...current,
    styles: { ...current.styles, [path]: content },
    ordering: {
      ...current.ordering,
      styleOrder: [...current.ordering.styleOrder, path],
    },
  };
}

export function updateDraftStyle(
  current: ReadonlyAuthoringDraftDataV1,
  path: string,
  content: string,
): ReadonlyAuthoringDraftDataV1 {
  if (!(path in current.styles)) {
    throw new WorkshopAuthoringError('STYLE_NOT_FOUND', 'The Draft style does not exist');
  }
  return {
    ...current,
    styles: { ...current.styles, [path]: content },
  };
}

export function deleteDraftStyle(
  current: ReadonlyAuthoringDraftDataV1,
  path: string,
): ReadonlyAuthoringDraftDataV1 {
  if (!(path in current.styles)) {
    throw new WorkshopAuthoringError('STYLE_NOT_FOUND', 'The Draft style does not exist');
  }
  const styles = { ...current.styles };
  delete styles[path];
  return {
    ...current,
    styles,
    ordering: {
      ...current.ordering,
      styleOrder: current.ordering.styleOrder.filter((candidate) => candidate !== path),
    },
  };
}

function isExactOrdering(
  proposed: readonly string[],
  expected: readonly string[],
): boolean {
  if (proposed.length !== expected.length) return false;
  const proposedSet = new Set(proposed);
  return proposedSet.size === proposed.length
    && expected.every((value) => proposedSet.has(value));
}

export function reorderDraftStyles(
  current: ReadonlyAuthoringDraftDataV1,
  styleOrder: readonly string[],
): ReadonlyAuthoringDraftDataV1 {
  if (!isExactOrdering(styleOrder, Object.keys(current.styles))) {
    throw new WorkshopAuthoringError(
      'STYLE_ORDER_INVALID',
      'Draft style ordering must exactly cover the current styles',
    );
  }
  return {
    ...current,
    ordering: { ...current.ordering, styleOrder: [...styleOrder] },
  };
}
