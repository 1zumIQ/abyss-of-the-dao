import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  authoringDraftBasicSliceValueSchemaV1,
  authoringDraftDataSchema,
  authoringDraftOpeningPresetsSliceValueSchemaV2,
  authoringDraftRelationsSliceValueSchemaV1,
  type AuthoringDraftBasicValue,
  type AuthoringDraftRelationsValue,
  type ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import { stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { isExactWorkshopOrder } from '@daoyuan/domain/entry-content';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  draftMutationBodySchemaV1,
  type OnDraft,
  type workshopDraftStyleLocatorSchema,
} from './contracts';

const updateDraftBasicBodyDataSchemaV1 = z.object({
  ...authoringDraftBasicSliceValueSchemaV1.shape,
  ...draftMutationBodySchemaV1.shape,
});

export const updateDraftBasicBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftBasicBodyDataSchemaV1,
);

const updateDraftRelationsBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  ...authoringDraftRelationsSliceValueSchemaV1.shape,
});

export const updateDraftRelationsBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftRelationsBodyDataSchemaV1,
);

const updateDraftReadmeBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  readme: authoringDraftDataSchema.shape.readme,
});

export const updateDraftReadmeBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftReadmeBodyDataSchemaV1,
);

const createDraftStyleBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  path: stylePathSchemaV1,
  content: normalizedTextSchema,
});

export const createDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  createDraftStyleBodyDataSchemaV1,
);

const updateDraftStyleBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  content: normalizedTextSchema,
});

export const updateDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  updateDraftStyleBodyDataSchemaV1,
);

export const deleteDraftStyleBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationBodySchemaV1,
);

const reorderDraftStylesBodyDataSchemaV1 = draftMutationBodySchemaV1.extend({
  styleOrder: z.array(stylePathSchemaV1),
});

export const reorderDraftStylesBodySchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  reorderDraftStylesBodyDataSchemaV1,
);

type StyleLocator = z.infer<typeof workshopDraftStyleLocatorSchema>;
export type UpdateDraftBasicCommandV1 = OnDraft<typeof updateDraftBasicBodySchemaV1>;
export type UpdateDraftRelationsCommandV1 = OnDraft<typeof updateDraftRelationsBodySchemaV1>;
export type UpdateDraftReadmeCommandV1 = OnDraft<typeof updateDraftReadmeBodySchemaV1>;
export type CreateDraftStyleCommandV1 = OnDraft<typeof createDraftStyleBodySchemaV1>;
export type UpdateDraftStyleCommandV1 = OnDraft<typeof updateDraftStyleBodySchemaV1, StyleLocator>;
export type DeleteDraftStyleCommandV1 = OnDraft<typeof deleteDraftStyleBodySchemaV1, StyleLocator>;
export type ReorderDraftStylesCommandV1 = OnDraft<typeof reorderDraftStylesBodySchemaV1>;

export function updateDraftBasic(
  current: ReadonlyAuthoringDraftData,
  basic: AuthoringDraftBasicValue,
): ReadonlyAuthoringDraftData {
  return {
    ...current,
    version: basic.version,
    displayName: basic.displayName,
    summary: basic.summary,
    tags: [...basic.tags],
  };
}

export function updateDraftRelations(
  current: ReadonlyAuthoringDraftData,
  relations: AuthoringDraftRelationsValue,
): ReadonlyAuthoringDraftData {
  return {
    ...current,
    dependencies: { ...relations.dependencies },
    conflicts: { ...relations.conflicts },
  };
}

export function updateDraftReadme(
  current: ReadonlyAuthoringDraftData,
  readme: string | null,
): ReadonlyAuthoringDraftData {
  return { ...current, readme };
}

export function createDraftStyle(
  current: ReadonlyAuthoringDraftData,
  path: string,
  content: string,
): ReadonlyAuthoringDraftData {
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
  current: ReadonlyAuthoringDraftData,
  path: string,
  content: string,
): ReadonlyAuthoringDraftData {
  if (!(path in current.styles)) {
    throw new WorkshopAuthoringError('STYLE_NOT_FOUND', 'The Draft style does not exist');
  }
  return {
    ...current,
    styles: { ...current.styles, [path]: content },
  };
}

export function deleteDraftStyle(
  current: ReadonlyAuthoringDraftData,
  path: string,
): ReadonlyAuthoringDraftData {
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

export function reorderDraftStyles(
  current: ReadonlyAuthoringDraftData,
  styleOrder: readonly string[],
): ReadonlyAuthoringDraftData {
  if (!isExactWorkshopOrder(styleOrder, Object.keys(current.styles))) {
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

const updateDraftOpeningPresetsDataSchemaV2 =
  authoringDraftOpeningPresetsSliceValueSchemaV2.safeExtend(
    draftMutationBodySchemaV1.shape,
  );
export const updateDraftOpeningPresetsBodySchemaV2 = createEnvelopeSchema(2, updateDraftOpeningPresetsDataSchemaV2);
export type UpdateDraftOpeningPresetsCommandV2 = OnDraft<typeof updateDraftOpeningPresetsBodySchemaV2>;
export function updateDraftOpeningPresets(
  draft: ReadonlyAuthoringDraftData,
  value: z.infer<typeof updateDraftOpeningPresetsDataSchemaV2>,
): ReadonlyAuthoringDraftData {
  return {
    ...draft,
    openingPresets: value.openingPresets,
    ordering: { ...draft.ordering, openingPresetOrder: value.openingPresetOrder },
  };
}
