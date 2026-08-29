import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  authoringDraftDataSchemaV1,
  draftEntrySchemaV1,
  draftStylePathSchemaV1,
  type AuthoringDraftDataV1,
} from './draft';
import { entryIdSchema, normalizedTextSchema } from './primitives';

export const AuthoringDraftSliceSchemaVersion = 1 as const;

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

const authoringDraftSliceDataSchemaV1 = z.discriminatedUnion('present', [
  z.strictObject({ present: z.literal(false) }),
  z.strictObject({ present: z.literal(true), value: z.unknown() }),
]);

const authoringDraftSliceEnvelopeSchemaV1 = createEnvelopeSchema(
  AuthoringDraftSliceSchemaVersion,
  authoringDraftSliceDataSchemaV1,
);

export const authoringDraftSliceCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSliceSchemaVersion,
  dataSchema: authoringDraftSliceDataSchemaV1,
  persistedSchema: authoringDraftSliceEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type AuthoringDraftSliceAddressV1 = z.infer<
  typeof authoringDraftSliceAddressSchemaV1
>;

export type AuthoringDraftSliceDataV1 = z.infer<
  typeof authoringDraftSliceDataSchemaV1
>;

const basicDraftSliceValueSchemaV1 = z.strictObject({
  version: authoringDraftDataSchemaV1.shape.version,
  displayName: authoringDraftDataSchemaV1.shape.displayName,
  summary: authoringDraftDataSchemaV1.shape.summary,
  tags: authoringDraftDataSchemaV1.shape.tags,
});

const relationsDraftSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchemaV1.shape.dependencies,
  conflicts: authoringDraftDataSchemaV1.shape.conflicts,
});

export function parseAuthoringDraftSlice(
  address: AuthoringDraftSliceAddressV1,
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
        value: authoringDraftDataSchemaV1.shape.readme.parse(data.value),
      });
    case 'ordering':
      return Object.freeze({
        kind: 'ordering',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV1.shape.ordering.parse(data.value),
      });
    case 'assets':
      return Object.freeze({
        kind: 'assets',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchemaV1.shape.assets.parse(data.value),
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
  draft: AuthoringDraftDataV1,
  address: AuthoringDraftSliceAddressV1,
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
      return { present: true, value: draft.ordering };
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
  draft: AuthoringDraftDataV1,
  slice: ParsedAuthoringDraftSliceV1,
): AuthoringDraftDataV1 {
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
      return { ...draft, ordering: slice.value };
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
