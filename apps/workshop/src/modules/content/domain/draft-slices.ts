import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  authoringDraftDataSchemaV1,
  authoringDraftDataSchemaV2,
  draftEntrySchemaV1,
  draftStylePathSchemaV1,
  type AuthoringDraftDataV2,
} from './draft';
import { entryIdSchema, normalizedTextSchema } from './primitives';

export const AuthoringDraftSliceSchemaVersion = 2 as const;

const fixedDraftSliceKindSchema = z.enum([
  'basic',
  'relations',
  'readme',
  'ordering',
  'assets',
]);

export const authoringDraftSliceAddressSchemaV1 = z.discriminatedUnion('kind', [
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
  persistedSchema: z.union([authoringDraftSliceEnvelopeSchemaV1, createEnvelopeSchema(2, authoringDraftSliceDataSchemaV1)]),
  migrate: (persisted) => persisted.data,
});

export type AuthoringDraftSliceAddressV1 = z.infer<
  typeof authoringDraftSliceAddressSchemaV1
>;

export type AuthoringDraftSliceDataV1 = z.infer<
  typeof authoringDraftSliceDataSchemaV1
>;

const basicDraftSliceValueSchemaV1 = z.strictObject({
  version: authoringDraftDataSchemaV2.shape.version,
  displayName: authoringDraftDataSchemaV2.shape.displayName,
  summary: authoringDraftDataSchemaV2.shape.summary,
  tags: authoringDraftDataSchemaV2.shape.tags,
});

const relationsDraftSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchemaV2.shape.dependencies,
  conflicts: authoringDraftDataSchemaV2.shape.conflicts,
});

export function parseAuthoringDraftSlice(
  address: AuthoringDraftSliceAddressV2,
  data: AuthoringDraftSliceDataV1,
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
        value: authoringDraftDataSchemaV2.shape.readme.parse(data.value),
      });
    case 'ordering':
      return Object.freeze({
        kind: 'ordering',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV1.shape.ordering.parse(data.value),
      });
    case 'opening_presets':
      return Object.freeze({ kind: 'opening_presets', itemKey: '', present: true, value: z.object({ openingPresets: authoringDraftDataSchemaV2.shape.openingPresets, openingPresetOrder: authoringDraftDataSchemaV2.shape.ordering.shape.openingPresetOrder }).parse(data.value) });
    case 'assets':
      return Object.freeze({
        kind: 'assets',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV2.shape.assets.parse(data.value),
      });
    case 'entry':
      return Object.freeze({
        kind: 'entry',
        itemKey: address.itemKey,
        present: true,
        value: draftEntrySchemaV1.parse(data.value),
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
  draft: AuthoringDraftDataV2,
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
      return { present: true, value: { worldbookOrder: draft.ordering.worldbookOrder, regexOrder: draft.ordering.regexOrder, styleOrder: draft.ordering.styleOrder } };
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
  draft: AuthoringDraftDataV2,
  slice: ParsedAuthoringDraftSliceV1,
): AuthoringDraftDataV2 {
  if (!slice.present) {
    if (slice.kind === 'entry') {
      const entries = { ...draft.entries };
      delete entries[slice.itemKey];
      return { ...draft, entries };
    }
    if (slice.kind === 'style') {
      const styles = { ...draft.styles };
      delete styles[slice.itemKey];
      return { ...draft, styles };
    }
  }

  switch (slice.kind) {
    case 'basic':
      return { ...draft, ...slice.value };
    case 'relations':
      return { ...draft, ...slice.value };
    case 'readme':
      return { ...draft, readme: slice.value };
    case 'ordering':
      return { ...draft, ordering: { ...draft.ordering, ...slice.value } };
    case 'opening_presets':
      return { ...draft, openingPresets: slice.value.openingPresets, ordering: { ...draft.ordering, openingPresetOrder: slice.value.openingPresetOrder } };
    case 'assets':
      return { ...draft, assets: slice.value };
    case 'entry':
      return {
        ...draft,
        entries: {
          ...draft.entries,
          [slice.itemKey]: slice.value,
        },
      };
    case 'style':
      return {
        ...draft,
        styles: {
          ...draft.styles,
          [slice.itemKey]: slice.value,
        },
      };
  }
}
