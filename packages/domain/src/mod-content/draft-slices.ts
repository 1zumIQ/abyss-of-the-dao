import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  authoringDraftDataSchemaV1,
  authoringDraftDataSchemaV3,
  authoringDraftOpeningPresetsSliceValueSchemaV2,
  draftEntrySchemaV1,
  draftEntrySchemaV3,
  draftStylePathSchemaV1,
  type AuthoringDraftDataV3,
} from './draft';
import { entryIdSchema, normalizedTextSchema } from './primitives';

export const AuthoringDraftSliceSchemaVersion = 3 as const;
export type AuthoringDraftSlicePersistedSchemaVersion = 1 | 2 | 3;

const fixedDraftSliceKindSchema = z.enum([
  'basic',
  'relations',
  'readme',
  'ordering',
  'assets',
]);

const authoringDraftSliceAddressSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: fixedDraftSliceKindSchema,
    itemKey: z.literal(''),
  }),
  z.strictObject({
    kind: z.literal('entry'),
    itemKey: entryIdSchema,
  }),
  z.strictObject({
    kind: z.literal('style'),
    itemKey: draftStylePathSchemaV1,
  }),
]);

export const authoringDraftSliceAddressSchemaV2 = z.union([
  authoringDraftSliceAddressSchemaV1,
  z.strictObject({ kind: z.literal('opening_presets'), itemKey: z.literal('') }),
]);
export type AuthoringDraftSliceAddressV2 = z.infer<typeof authoringDraftSliceAddressSchemaV2>;

const authoringDraftSliceDataSchemaV1 = z.discriminatedUnion('present', [
  z.strictObject({ present: z.literal(false) }),
  z.strictObject({ present: z.literal(true), value: z.unknown() }),
]);

const authoringDraftSliceEnvelopeSchemaV1 = createEnvelopeSchema(
  1,
  authoringDraftSliceDataSchemaV1,
);

export const authoringDraftSliceCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSliceSchemaVersion,
  dataSchema: authoringDraftSliceDataSchemaV1,
  persistedSchema: z.union([
    authoringDraftSliceEnvelopeSchemaV1,
    createEnvelopeSchema(2, authoringDraftSliceDataSchemaV1),
    createEnvelopeSchema(3, authoringDraftSliceDataSchemaV1),
  ]),
  migrate: (persisted) => persisted.data,
});

export type AuthoringDraftSliceDataV1 = z.infer<
  typeof authoringDraftSliceDataSchemaV1
>;

const basicDraftSliceValueSchemaV1 = z.strictObject({
  version: authoringDraftDataSchemaV3.shape.version,
  displayName: authoringDraftDataSchemaV3.shape.displayName,
  summary: authoringDraftDataSchemaV3.shape.summary,
  tags: authoringDraftDataSchemaV3.shape.tags,
});

const relationsDraftSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchemaV3.shape.dependencies,
  conflicts: authoringDraftDataSchemaV3.shape.conflicts,
});

/** Slice v3 ordering adds script order; opening preset order keeps its own slice. */
const orderingDraftSliceValueSchemaV3 = authoringDraftDataSchemaV3.shape.ordering
  .omit({ openingPresetOrder: true });

/**
 * Parses one slice value with the schema of the slice envelope version that
 * stored it. Shipped v1/v2 entry and ordering slices keep their historical
 * value schemas; only v3 slices can hold script entries and script order.
 */
export function parseAuthoringDraftSlice(
  address: AuthoringDraftSliceAddressV2,
  data: AuthoringDraftSliceDataV1,
  schemaVersion: AuthoringDraftSlicePersistedSchemaVersion = AuthoringDraftSliceSchemaVersion,
) {
  if (!data.present) {
    if (address.kind === 'entry') {
      return Object.freeze({
        kind: 'entry',
        itemKey: address.itemKey,
        present: false,
      });
    }
    if (address.kind === 'style') {
      return Object.freeze({
        kind: 'style',
        itemKey: address.itemKey,
        present: false,
      });
    }
    throw new TypeError(`Workshop Draft ${address.kind} slice cannot be absent`);
  }

  switch (address.kind) {
    case 'basic':
      return Object.freeze({
        kind: 'basic',
        itemKey: '',
        present: true,
        value: basicDraftSliceValueSchemaV1.parse(data.value),
      });
    case 'relations':
      return Object.freeze({
        kind: 'relations',
        itemKey: '',
        present: true,
        value: relationsDraftSliceValueSchemaV1.parse(data.value),
      });
    case 'readme':
      return Object.freeze({
        kind: 'readme',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV3.shape.readme.parse(data.value),
      });
    case 'ordering':
      return Object.freeze({
        kind: 'ordering',
        itemKey: '',
        present: true,
        value: schemaVersion === 3
          ? orderingDraftSliceValueSchemaV3.parse(data.value)
          : authoringDraftDataSchemaV1.shape.ordering.parse(data.value),
      });
    case 'opening_presets':
      return Object.freeze({ kind: 'opening_presets', itemKey: '', present: true, value: authoringDraftOpeningPresetsSliceValueSchemaV2.parse(data.value) });
    case 'assets':
      return Object.freeze({
        kind: 'assets',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV3.shape.assets.parse(data.value),
      });
    case 'entry':
      return Object.freeze({
        kind: 'entry',
        itemKey: address.itemKey,
        present: true,
        value: schemaVersion === 3
          ? draftEntrySchemaV3.parse(data.value)
          : draftEntrySchemaV1.parse(data.value),
      });
    case 'style':
      return Object.freeze({
        kind: 'style',
        itemKey: address.itemKey,
        present: true,
        value: normalizedTextSchema.parse(data.value),
      });
  }
}

export type ParsedAuthoringDraftSliceV1 = ReturnType<
  typeof parseAuthoringDraftSlice
>;

export function readAuthoringDraftSlice(
  draft: AuthoringDraftDataV3,
  address: AuthoringDraftSliceAddressV2,
): AuthoringDraftSliceDataV1 {
  switch (address.kind) {
    case 'basic':
      return {
        present: true,
        value: {
          version: draft.version,
          displayName: draft.displayName,
          summary: draft.summary,
          tags: draft.tags,
        },
      };
    case 'relations':
      return {
        present: true,
        value: {
          dependencies: draft.dependencies,
          conflicts: draft.conflicts,
        },
      };
    case 'readme':
      return { present: true, value: draft.readme };
    case 'ordering':
      return {
        present: true,
        value: {
          worldbookOrder: draft.ordering.worldbookOrder,
          regexOrder: draft.ordering.regexOrder,
          styleOrder: draft.ordering.styleOrder,
          scriptOrder: draft.ordering.scriptOrder,
        },
      };
    case 'opening_presets':
      return { present: true, value: { openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder } };
    case 'assets':
      return { present: true, value: draft.assets };
    case 'entry': {
      const value = draft.entries[address.itemKey];
      return value === undefined
        ? { present: false }
        : { present: true, value };
    }
    case 'style': {
      const value = draft.styles[address.itemKey];
      return value === undefined
        ? { present: false }
        : { present: true, value };
    }
  }
}

export function applyAuthoringDraftSlice(
  draft: AuthoringDraftDataV3,
  slice: ParsedAuthoringDraftSliceV1,
): AuthoringDraftDataV3 {
  return applyAuthoringDraftSlices(draft, [slice]);
}

/** Applies a persisted overlay without copying growing collections per item. */
export function applyAuthoringDraftSlices(
  draft: AuthoringDraftDataV3,
  slices: readonly ParsedAuthoringDraftSliceV1[],
): AuthoringDraftDataV3 {
  if (slices.length === 0) return draft;
  const result = {
    ...draft,
    entries: slices.some((slice) => slice.kind === 'entry') ? { ...draft.entries } : draft.entries,
    styles: slices.some((slice) => slice.kind === 'style') ? { ...draft.styles } : draft.styles,
  };
  for (const slice of slices) {
    switch (slice.kind) {
      case 'basic':
        result.version = slice.value.version;
        result.displayName = slice.value.displayName;
        result.summary = slice.value.summary;
        result.tags = slice.value.tags;
        break;
      case 'relations':
        result.dependencies = slice.value.dependencies;
        result.conflicts = slice.value.conflicts;
        break;
      case 'readme':
        result.readme = slice.value;
        break;
      case 'ordering':
        result.ordering = { ...result.ordering, ...slice.value };
        break;
      case 'opening_presets':
        result.openingPresets = slice.value.openingPresets;
        result.ordering = { ...result.ordering, openingPresetOrder: slice.value.openingPresetOrder };
        break;
      case 'assets':
        result.assets = slice.value;
        break;
      case 'entry':
        if (slice.present) result.entries[slice.itemKey] = slice.value;
        else delete result.entries[slice.itemKey];
        break;
      case 'style':
        if (slice.present) result.styles[slice.itemKey] = slice.value;
        else delete result.styles[slice.itemKey];
        break;
    }
  }
  return result;
}
