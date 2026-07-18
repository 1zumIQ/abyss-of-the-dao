import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  authoringDraftDataSchemaV1,
  draftEntrySchemaV1,
  entryIdSchema,
  labelSchema,
  projectDraftEntryPlatformIdentity,
  variantIdSchema,
  type AuthoringDraftDataV1,
  type DraftEntryV1,
} from '@/modules/content/domain';

import {
  WorkshopAuthoringCommandSchemaVersion,
  WorkshopAuthoringError,
  savedAuthoringDraftSchemaV1,
  workshopDraftIdSchema,
} from './contracts';

export const draftEntryTypeSchemaV1 = z.enum(['worldbook', 'character', 'regex']);

const draftMutationAddressSchemaV1 = z.strictObject({
  draftId: workshopDraftIdSchema,
  expectedRevision: z.number().int().nonnegative().safe(),
});

export const createDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({
    type: draftEntryTypeSchemaV1,
    label: labelSchema,
  }),
).strict();

export const updateDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({
    entryId: entryIdSchema,
    entry: draftEntrySchemaV1,
  }),
).strict();

const convertDraftEntryDataSchemaV1 = z.discriminatedUnion('targetType', [
  z.strictObject({
    ...draftMutationAddressSchemaV1.shape,
    entryId: entryIdSchema,
    targetType: z.literal('worldbook'),
  }),
  z.strictObject({
    ...draftMutationAddressSchemaV1.shape,
    entryId: entryIdSchema,
    targetType: z.literal('character'),
    displayName: labelSchema,
  }),
]);

export const convertDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  convertDraftEntryDataSchemaV1,
).strict();

export const deleteDraftEntryCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({ entryId: entryIdSchema }),
).strict();

export const reorderDraftEntriesCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({
    worldbookOrder: z.array(entryIdSchema),
    regexOrder: z.array(entryIdSchema),
  }),
).strict();

export const createPortraitVariantCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({
    entryId: entryIdSchema,
    label: labelSchema,
  }),
).strict();

export const deletePortraitVariantCommandSchemaV1 = createEnvelopeSchema(
  WorkshopAuthoringCommandSchemaVersion,
  draftMutationAddressSchemaV1.extend({
    entryId: entryIdSchema,
    variantId: variantIdSchema,
  }),
).strict();

export const createdDraftEntrySchemaV1 = savedAuthoringDraftSchemaV1.extend({
  entryId: entryIdSchema,
}).strict();

export const createdPortraitVariantSchemaV1 = savedAuthoringDraftSchemaV1.extend({
  entryId: entryIdSchema,
  variantId: variantIdSchema,
}).strict();

export type CreateDraftEntryCommandV1 = z.infer<typeof createDraftEntryCommandSchemaV1>;
export type UpdateDraftEntryCommandV1 = z.infer<typeof updateDraftEntryCommandSchemaV1>;
export type ConvertDraftEntryCommandV1 = z.infer<typeof convertDraftEntryCommandSchemaV1>;
export type DeleteDraftEntryCommandV1 = z.infer<typeof deleteDraftEntryCommandSchemaV1>;
export type ReorderDraftEntriesCommandV1 = z.infer<typeof reorderDraftEntriesCommandSchemaV1>;
export type CreatePortraitVariantCommandV1 = z.infer<
  typeof createPortraitVariantCommandSchemaV1
>;
export type DeletePortraitVariantCommandV1 = z.infer<
  typeof deletePortraitVariantCommandSchemaV1
>;
export type CreatedDraftEntry = z.infer<typeof createdDraftEntrySchemaV1>;
export type CreatedPortraitVariant = z.infer<typeof createdPortraitVariantSchemaV1>;

export type DraftEntryIdentityFactory = Readonly<{
  entryId: () => string;
  regexId: () => string;
  variantId: () => string;
}>;

function blankWorldbook(localId: number, label: string) {
  return {
    id: localId,
    keys: [],
    secondary_keys: [],
    comment: label,
    content: '',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function nextWorldbookLocalId(draft: AuthoringDraftDataV1): number {
  const ids = Object.values(draft.entries).flatMap((entry) => {
    if (entry.type === 'regex') return [];
    return [entry.type === 'character' ? entry.content.worldbook.id : entry.content.id];
  });
  return ids.length === 0 ? 0 : Math.max(...ids) + 1;
}

function withValidatedDraft(draft: AuthoringDraftDataV1): AuthoringDraftDataV1 {
  return authoringDraftDataSchemaV1.parse(draft);
}

export function createDraftEntry(
  current: AuthoringDraftDataV1,
  input: Readonly<{ type: z.infer<typeof draftEntryTypeSchemaV1>; label: string }>,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: AuthoringDraftDataV1; entryId: string }> {
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const localId = nextWorldbookLocalId(current);
  const entry: DraftEntryV1 = input.type === 'worldbook'
    ? { type: 'worldbook', content: blankWorldbook(localId, input.label) }
    : input.type === 'character'
      ? {
        type: 'character',
        content: {
          displayName: input.label,
          worldbook: blankWorldbook(localId, input.label),
          portrait: null,
          portraitVariants: [],
        },
      }
      : {
        type: 'regex',
        content: {
          id: z.uuidv4().parse(identities.regexId()),
          scriptName: input.label,
          disabled: false,
          runOnEdit: false,
          findRegex: '',
          trimStrings: [],
          replaceString: '',
          placement: [],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      };
  return Object.freeze({
    entryId,
    draft: withValidatedDraft({
      ...current,
      entries: { ...current.entries, [entryId]: entry },
      ordering: {
        ...current.ordering,
        worldbookOrder: input.type === 'regex'
          ? current.ordering.worldbookOrder
          : [...current.ordering.worldbookOrder, entryId],
        regexOrder: input.type === 'regex'
          ? [...current.ordering.regexOrder, entryId]
          : current.ordering.regexOrder,
      },
    }),
  });
}

export function updateDraftEntry(
  current: AuthoringDraftDataV1,
  entryId: string,
  nextEntry: DraftEntryV1,
): AuthoringDraftDataV1 {
  const currentEntry = current.entries[entryId];
  if (!currentEntry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  const previousIdentity = projectDraftEntryPlatformIdentity(currentEntry);
  const nextIdentity = projectDraftEntryPlatformIdentity(nextEntry);
  if (
    previousIdentity.type !== nextIdentity.type
    || previousIdentity.localId !== nextIdentity.localId
    || (
      currentEntry.type === 'character'
      && nextEntry.type === 'character'
      && (
        previousIdentity.variantIds.length !== nextIdentity.variantIds.length
        || previousIdentity.variantIds.some((id, index) => id !== nextIdentity.variantIds[index])
      )
    )
  ) {
    throw new WorkshopAuthoringError(
      'ENTRY_IDENTITY_CHANGED',
      'Platform-managed entry identity cannot be changed',
    );
  }
  return withValidatedDraft({
    ...current,
    entries: { ...current.entries, [entryId]: nextEntry },
  });
}

export function convertDraftEntry(
  current: AuthoringDraftDataV1,
  entryId: string,
  conversion: Readonly<
    | { targetType: 'worldbook' }
    | { targetType: 'character'; displayName: string }
  >,
): AuthoringDraftDataV1 {
  const entry = current.entries[entryId];
  if (!entry) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  if (entry.type === 'regex' || entry.type === conversion.targetType) {
    throw new WorkshopAuthoringError(
      'ENTRY_CONVERSION_INVALID',
      'Only Worldbook and Character entries can convert to the other representation',
    );
  }

  let converted: DraftEntryV1;
  if (conversion.targetType === 'character') {
    if (entry.type !== 'worldbook') {
      throw new WorkshopAuthoringError(
        'ENTRY_CONVERSION_INVALID',
        'Character conversion requires a Worldbook source entry',
      );
    }
    converted = {
      type: 'character',
      content: {
        displayName: conversion.displayName,
        worldbook: entry.content,
        portrait: null,
        portraitVariants: [],
      },
    };
  } else {
    if (entry.type !== 'character') {
      throw new WorkshopAuthoringError(
        'ENTRY_CONVERSION_INVALID',
        'Worldbook conversion requires a Character source entry',
      );
    }
    converted = {
      type: 'worldbook',
      content: entry.content.worldbook,
    };
  }

  return withValidatedDraft({
    ...current,
    entries: { ...current.entries, [entryId]: converted },
  });
}

export function deleteDraftEntry(
  current: AuthoringDraftDataV1,
  entryId: string,
): AuthoringDraftDataV1 {
  if (!(entryId in current.entries)) {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  }
  const entries = { ...current.entries };
  delete entries[entryId];
  return withValidatedDraft({
    ...current,
    entries,
    ordering: {
      ...current.ordering,
      worldbookOrder: current.ordering.worldbookOrder.filter((id) => id !== entryId),
      regexOrder: current.ordering.regexOrder.filter((id) => id !== entryId),
    },
  });
}

export function reorderDraftEntries(
  current: AuthoringDraftDataV1,
  ordering: Readonly<{ worldbookOrder: readonly string[]; regexOrder: readonly string[] }>,
): AuthoringDraftDataV1 {
  const result = authoringDraftDataSchemaV1.safeParse({
    ...current,
    ordering: {
      ...current.ordering,
      worldbookOrder: ordering.worldbookOrder,
      regexOrder: ordering.regexOrder,
    },
  });
  if (!result.success) {
    throw new WorkshopAuthoringError(
      'ENTRY_ORDER_INVALID',
      'Entry ordering must exactly cover the current Draft entries',
    );
  }
  return result.data;
}

export function createPortraitVariant(
  current: AuthoringDraftDataV1,
  entryId: string,
  label: string,
  identities: DraftEntryIdentityFactory,
): Readonly<{ draft: AuthoringDraftDataV1; variantId: string }> {
  const entry = current.entries[entryId];
  if (!entry || entry.type !== 'character') {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Character entry does not exist');
  }
  const variantId = variantIdSchema.parse(identities.variantId());
  return Object.freeze({
    variantId,
    draft: withValidatedDraft({
      ...current,
      entries: {
        ...current.entries,
        [entryId]: {
          ...entry,
          content: {
            ...entry.content,
            portraitVariants: [
              ...entry.content.portraitVariants,
              { id: variantId, label, image: null },
            ],
          },
        },
      },
    }),
  });
}

export function deletePortraitVariant(
  current: AuthoringDraftDataV1,
  entryId: string,
  variantId: string,
): AuthoringDraftDataV1 {
  const entry = current.entries[entryId];
  if (!entry || entry.type !== 'character') {
    throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Character entry does not exist');
  }
  if (!entry.content.portraitVariants.some(({ id }) => id === variantId)) {
    throw new WorkshopAuthoringError(
      'PORTRAIT_VARIANT_NOT_FOUND',
      'The Character portrait variant does not exist',
    );
  }
  return withValidatedDraft({
    ...current,
    entries: {
      ...current.entries,
      [entryId]: {
        ...entry,
        content: {
          ...entry.content,
          portraitVariants: entry.content.portraitVariants.filter(({ id }) => id !== variantId),
        },
      },
    },
  });
}
