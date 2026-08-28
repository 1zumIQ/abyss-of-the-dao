import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  draftStylePathSchemaV1,
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  workshopPackageTagsSchema,
  packageTitleInputSchema,
  type ReadonlyAuthoringDraftDataV1,
} from '@/modules/content/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  workshopDraftIdSchema,
} from './contracts';

const draftSectionMutationBodySchemaV1 = z.object({
  expectedRevision: z.number().int().nonnegative().safe(),
});
const draftSectionMutationAddressSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  draftId: workshopDraftIdSchema,
});

const updateDraftBasicBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  version: normalizedTextSchema,
  displayName: packageTitleInputSchema,
  summary: packageSummaryInputSchema,
  tags: workshopPackageTagsSchema,
});

export const updateDraftBasicBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftBasicBodyDataSchemaV1,
);

export const updateDraftBasicCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftBasicBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

const updateDraftRelationsBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  dependencies: z.record(labelSchema, normalizedTextSchema),
  conflicts: z.record(labelSchema, normalizedTextSchema),
});

export const updateDraftRelationsBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftRelationsBodyDataSchemaV1,
);

export const updateDraftRelationsCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftRelationsBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

const updateDraftReadmeBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  readme: normalizedTextSchema.nullable(),
});

export const updateDraftReadmeBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftReadmeBodyDataSchemaV1,
);

export const updateDraftReadmeCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftReadmeBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

const draftStyleMutationAddressSchemaV1 = draftSectionMutationAddressSchemaV1.extend({
  path: draftStylePathSchemaV1,
});

const createDraftStyleBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  path: draftStylePathSchemaV1,
  content: normalizedTextSchema,
});

export const createDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  createDraftStyleBodyDataSchemaV1,
);

export const createDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  createDraftStyleBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
);

const updateDraftStyleBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  content: normalizedTextSchema,
});

export const updateDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftStyleBodyDataSchemaV1,
);

export const updateDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftStyleMutationAddressSchemaV1.extend({ content: normalizedTextSchema }),
);

export const deleteDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftSectionMutationBodySchemaV1,
);

export const deleteDraftStyleCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftStyleMutationAddressSchemaV1,
);

const reorderDraftStylesBodyDataSchemaV1 = draftSectionMutationBodySchemaV1.extend({
  styleOrder: z.array(draftStylePathSchemaV1),
});

export const reorderDraftStylesBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  reorderDraftStylesBodyDataSchemaV1,
);

export const reorderDraftStylesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  reorderDraftStylesBodyDataSchemaV1.extend({ draftId: workshopDraftIdSchema }),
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
  basic: Pick<
    ReadonlyAuthoringDraftDataV1,
    'version' | 'displayName' | 'summary' | 'tags'
  >,
): ReadonlyAuthoringDraftDataV1 {
  return {
    ...current,
    version: basic.version,
    displayName: basic.displayName,
    summary: basic.summary,
    tags: [...basic.tags],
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
