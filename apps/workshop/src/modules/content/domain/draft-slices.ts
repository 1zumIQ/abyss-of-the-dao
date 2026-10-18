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
});

const relationsDraftSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchemaV1.shape.dependencies,
  conflicts: authoringDraftDataSchemaV1.shape.conflicts,
});

export function parseAuthoringDraftSliceValue(
  address: AuthoringDraftSliceAddressV1,
  data: AuthoringDraftSliceDataV1,
): AuthoringDraftSliceDataV1 {
  if (!data.present) {
    if (address.kind !== 'entry' && address.kind !== 'style') {
      throw new TypeError(`Workshop Draft ${address.kind} slice cannot be absent`);
    }
    return data;
  }

  const value = (() => {
    switch (address.kind) {
      case 'basic':
        return basicDraftSliceValueSchemaV1.parse(data.value);
      case 'relations':
        return relationsDraftSliceValueSchemaV1.parse(data.value);
      case 'readme':
        return authoringDraftDataSchemaV1.shape.readme.parse(data.value);
      case 'ordering':
        return authoringDraftDataSchemaV1.shape.ordering.parse(data.value);
      case 'assets':
        return authoringDraftDataSchemaV1.shape.assets.parse(data.value);
      case 'entry':
        return draftEntrySchemaV1.parse(data.value);
      case 'style':
        return normalizedTextSchema.parse(data.value);
    }
  })();

  return Object.freeze({ present: true, value });
}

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
  address: AuthoringDraftSliceAddressV1,
  rawData: AuthoringDraftSliceDataV1,
): AuthoringDraftDataV1 {
  const data = parseAuthoringDraftSliceValue(address, rawData);
  if (!data.present) {
    if (address.kind === 'entry') {
      const entries = { ...draft.entries };
      delete entries[address.itemKey];
      return { ...draft, entries };
    }
    if (address.kind === 'style') {
      const styles = { ...draft.styles };
      delete styles[address.itemKey];
      return { ...draft, styles };
    }
    throw new TypeError(`Workshop Draft ${address.kind} slice cannot be absent`);
  }

  switch (address.kind) {
    case 'basic': {
      const value = basicDraftSliceValueSchemaV1.parse(data.value);
      return { ...draft, ...value };
    }
    case 'relations': {
      const value = relationsDraftSliceValueSchemaV1.parse(data.value);
      return { ...draft, ...value };
    }
    case 'readme':
      return {
        ...draft,
        readme: authoringDraftDataSchemaV1.shape.readme.parse(data.value),
      };
    case 'ordering':
      return {
        ...draft,
        ordering: authoringDraftDataSchemaV1.shape.ordering.parse(data.value),
      };
    case 'assets':
      return {
        ...draft,
        assets: authoringDraftDataSchemaV1.shape.assets.parse(data.value),
      };
    case 'entry':
      return {
        ...draft,
        entries: {
          ...draft.entries,
          [address.itemKey]: draftEntrySchemaV1.parse(data.value),
        },
      };
    case 'style':
      return {
        ...draft,
        styles: {
          ...draft.styles,
          [address.itemKey]: normalizedTextSchema.parse(data.value),
        },
      };
  }
}

export function authoringDraftSliceAddresses(
  ...drafts: readonly AuthoringDraftDataV1[]
): readonly AuthoringDraftSliceAddressV1[] {
  const fixed = fixedDraftSliceKindSchema.options.map((kind) => ({
    kind,
    itemKey: '' as const,
  }));
  const entryIds = new Set(drafts.flatMap((draft) => Object.keys(draft.entries)));
  const stylePaths = new Set(drafts.flatMap((draft) => Object.keys(draft.styles)));
  return Object.freeze([
    ...fixed,
    ...[...entryIds].sort().map((itemKey) => authoringDraftSliceAddressSchemaV1.parse({
      kind: 'entry',
      itemKey,
    })),
    ...[...stylePaths].sort().map((itemKey) => authoringDraftSliceAddressSchemaV1.parse({
      kind: 'style',
      itemKey,
    })),
  ]);
}
