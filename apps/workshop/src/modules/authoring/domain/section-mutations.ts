import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  authoringDraftDataSchemaV1,
  draftStylePathSchemaV1,
  labelSchema,
  normalizedTextSchema,
  packageSummaryInputSchema,
  packageTitleInputSchema,
  type AuthoringDraftDataV1,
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

function parseDraft(candidate: AuthoringDraftDataV1): AuthoringDraftDataV1 {
  return authoringDraftDataSchemaV1.parse(candidate);
}

export function updateDraftBasic(
  current: AuthoringDraftDataV1,
  basic: Readonly<{ version: string; displayName: string; summary: string }>,
): AuthoringDraftDataV1 {
  return parseDraft({
    ...current,
    version: basic.version,
    displayName: basic.displayName,
    summary: basic.summary,
  });
}

export function updateDraftRelations(
  current: AuthoringDraftDataV1,
  relations: Readonly<{
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>,
): AuthoringDraftDataV1 {
  return parseDraft({
    ...current,
    dependencies: { ...relations.dependencies },
    conflicts: { ...relations.conflicts },
  });
}

export function updateDraftReadme(
  current: AuthoringDraftDataV1,
  readme: string | null,
): AuthoringDraftDataV1 {
  return parseDraft({ ...current, readme });
}

export function createDraftStyle(
  current: AuthoringDraftDataV1,
  path: string,
  content: string,
): AuthoringDraftDataV1 {
  if (path in current.styles) {
    throw new WorkshopAuthoringError(
      'STYLE_PATH_CONFLICT',
      'The Draft style path is already in use',
    );
  }
  return parseDraft({
    ...current,
    styles: { ...current.styles, [path]: content },
    ordering: {
      ...current.ordering,
      styleOrder: [...current.ordering.styleOrder, path],
    },
  });
}

export function updateDraftStyle(
  current: AuthoringDraftDataV1,
  path: string,
  content: string,
): AuthoringDraftDataV1 {
  if (!(path in current.styles)) {
    throw new WorkshopAuthoringError('STYLE_NOT_FOUND', 'The Draft style does not exist');
  }
  return parseDraft({
    ...current,
    styles: { ...current.styles, [path]: content },
  });
}

export function deleteDraftStyle(
  current: AuthoringDraftDataV1,
  path: string,
): AuthoringDraftDataV1 {
  if (!(path in current.styles)) {
    throw new WorkshopAuthoringError('STYLE_NOT_FOUND', 'The Draft style does not exist');
  }
  const styles = { ...current.styles };
  delete styles[path];
  return parseDraft({
    ...current,
    styles,
    ordering: {
      ...current.ordering,
      styleOrder: current.ordering.styleOrder.filter((candidate) => candidate !== path),
    },
  });
}

export function reorderDraftStyles(
  current: AuthoringDraftDataV1,
  styleOrder: readonly string[],
): AuthoringDraftDataV1 {
  const parsed = authoringDraftDataSchemaV1.safeParse({
    ...current,
    ordering: { ...current.ordering, styleOrder },
  });
  if (!parsed.success) {
    throw new WorkshopAuthoringError(
      'STYLE_ORDER_INVALID',
      'Draft style ordering must exactly cover the current styles',
    );
  }
  return parsed.data;
}
