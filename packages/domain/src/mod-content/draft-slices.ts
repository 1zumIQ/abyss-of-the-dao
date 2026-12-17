import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  byWorkshopEntryContentVersion,
  withWorkshopEntryOperation,
  workshopEntryOrderingShapeAt,
  workshopTaggedEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { workshopTaggedAuthoringEntryUnion } from '@daoyuan/domain/entry-content/resource';

import {
  assertNoLegacyInlineEntryContent,
  authoringDraftDataSchema,
  authoringDraftDataSchemaV1,
  authoringDraftOpeningPresetsSliceValueSchemaV2,
  draftEntrySchemaV1,
  draftStylePathSchemaV1,
  type AuthoringDraftData,
  type AuthoringDraftEntry,
} from './draft';
import { entryIdSchema } from './primitives';
import { normalizedTextSchema } from '@daoyuan/schema/text';

const AuthoringDraftSliceSchemaVersion = 4 as const;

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

const storedSliceEnvelopes = [
  createEnvelopeSchema(1, authoringDraftSliceDataSchemaV1),
  createEnvelopeSchema(2, authoringDraftSliceDataSchemaV1),
  createEnvelopeSchema(3, authoringDraftSliceDataSchemaV1),
  createEnvelopeSchema(AuthoringDraftSliceSchemaVersion, authoringDraftSliceDataSchemaV1),
] as const;

export const authoringDraftSliceVersionSchema = z.union(storedSliceEnvelopes.map(({ shape }) => shape.schemaVersion));
export type AuthoringDraftSlicePersistedSchemaVersion = z.output<typeof authoringDraftSliceVersionSchema>;

export const authoringDraftSliceCodec = createVersionedEnvelopeCodec({
  schemaVersion: AuthoringDraftSliceSchemaVersion,
  dataSchema: authoringDraftSliceDataSchemaV1,
  persistedSchema: z.discriminatedUnion('schemaVersion', storedSliceEnvelopes),
  migrate: (persisted) => persisted.data,
});

export type AuthoringDraftSliceDataV1 = z.infer<
  typeof authoringDraftSliceDataSchemaV1
>;

const basicDraftSliceValueSchemaV1 = z.strictObject({
  version: authoringDraftDataSchema.shape.version,
  displayName: authoringDraftDataSchema.shape.displayName,
  summary: authoringDraftDataSchema.shape.summary,
  tags: authoringDraftDataSchema.shape.tags,
});

const relationsDraftSliceValueSchemaV1 = z.strictObject({
  dependencies: authoringDraftDataSchema.shape.dependencies,
  conflicts: authoringDraftDataSchema.shape.conflicts,
});

/**
 * Slice v3 entry and ordering values carry their own entry-content tag; the
 * opening preset order keeps its own slice.
 */
const entryDraftSliceValueSchemaV3 = workshopTaggedEntryUnion('draft');
/** Slice v4 entry values hold Regex/script entries as resource references. */
const entryDraftSliceValueSchemaV4 = workshopTaggedAuthoringEntryUnion('draft');
const orderingDraftSliceValueSchemaV3 = byWorkshopEntryContentVersion((version) => z.strictObject({
  contentVersion: z.literal(version),
  ...workshopEntryOrderingShapeAt(version),
  styleOrder: z.array(draftStylePathSchemaV1),
}));

/**
 * Untagged shipped v1/v2 entry and ordering values are entry-content 1. Tagged
 * v3 values are read by their own tag, so a slice envelope version never
 * selects entry content.
 */
function parseEntrySliceValue(
  value: unknown,
  schemaVersion: AuthoringDraftSlicePersistedSchemaVersion,
): { contentVersion: WorkshopEntryContentVersion; value: AuthoringDraftEntry } {
  if (schemaVersion === 4) {
    const { contentVersion, ...entry } = entryDraftSliceValueSchemaV4.parse(value);
    return { contentVersion, value: entry as AuthoringDraftEntry };
  }
  // Shipped slices hold native bodies; a Regex/script body must first move
  // to a resource.
  const parsed = schemaVersion === 3
    ? (({ contentVersion, ...entry }) => ({ contentVersion, value: entry }))(entryDraftSliceValueSchemaV3.parse(value))
    : { contentVersion: 1 as WorkshopEntryContentVersion, value: draftEntrySchemaV1.parse(value) };
  assertNoLegacyInlineEntryContent({ entry: parsed.value }, 'Authoring Draft slice');
  return parsed as { contentVersion: WorkshopEntryContentVersion; value: AuthoringDraftEntry };
}

function parseOrderingSliceValue(value: unknown, schemaVersion: AuthoringDraftSlicePersistedSchemaVersion) {
  if (schemaVersion === 1 || schemaVersion === 2) {
    return {
      contentVersion: 1 as WorkshopEntryContentVersion,
      value: authoringDraftDataSchemaV1.shape.ordering.parse(value) as OrderingSliceValue,
    };
  }
  const { contentVersion, ...ordering } = orderingDraftSliceValueSchemaV3.parse(value);
  return { contentVersion, value: ordering as OrderingSliceValue };
}

/** Entry orderings of the slice's tag and the style order. */
type OrderingSliceValue = Readonly<Partial<Omit<AuthoringDraftData['ordering'], 'openingPresetOrder'>>
  & Pick<AuthoringDraftData['ordering'], 'styleOrder'>>;

/**
 * Parses one slice value. Entry and ordering slices keep the entry-content
 * version they were read with, so a re-encoded slice keeps its tag.
 */
export function parseAuthoringDraftSlice(
  address: AuthoringDraftSliceAddressV2,
  data: AuthoringDraftSliceDataV1,
  schemaVersion: AuthoringDraftSlicePersistedSchemaVersion = AuthoringDraftSliceSchemaVersion,
) {
  if (!data.present) {
    if (address.kind === 'entry' || address.kind === 'style') {
      return Object.freeze({ kind: address.kind, itemKey: address.itemKey, present: false as const });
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
        value: authoringDraftDataSchema.shape.readme.parse(data.value),
      });
    case 'ordering':
      return Object.freeze({
        kind: 'ordering',
        itemKey: '',
        present: true,
        ...parseOrderingSliceValue(data.value, schemaVersion),
      });
    case 'opening_presets':
      return Object.freeze({ kind: 'opening_presets', itemKey: '', present: true, value: authoringDraftOpeningPresetsSliceValueSchemaV2.parse(data.value) });
    case 'assets':
      return Object.freeze({
        kind: 'assets',
        itemKey: '',
        present: true,
        value: authoringDraftDataSchema.shape.assets.parse(data.value),
      });
    case 'entry':
      return Object.freeze({
        kind: 'entry',
        itemKey: address.itemKey,
        present: true,
        ...parseEntrySliceValue(data.value, schemaVersion),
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

/** The slice data that stores a parsed slice, with its entry-content tag. */
export function authoringDraftSliceData(slice: ParsedAuthoringDraftSliceV1): AuthoringDraftSliceDataV1 {
  if (!slice.present) return Object.freeze({ present: false });
  return Object.freeze({
    present: true,
    value: 'contentVersion' in slice ? { contentVersion: slice.contentVersion, ...slice.value } : slice.value,
  });
}

export function readAuthoringDraftSlice(
  draft: AuthoringDraftData,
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
    case 'ordering': {
      const { openingPresetOrder: ignoredOpeningPresetOrder, ...ordering } = draft.ordering;
      return { present: true, value: { contentVersion: draft.contentVersion, ...ordering } };
    }
    case 'opening_presets':
      return { present: true, value: { openingPresets: draft.openingPresets, openingPresetOrder: draft.ordering.openingPresetOrder } };
    case 'assets':
      return { present: true, value: draft.assets };
    case 'entry': {
      const value = draft.entries[address.itemKey];
      return value === undefined
        ? { present: false }
        : { present: true, value: { contentVersion: draft.contentVersion, ...value } };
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
  draft: AuthoringDraftData,
  slice: ParsedAuthoringDraftSliceV1,
): AuthoringDraftData {
  return applyAuthoringDraftSlices(draft, [slice]);
}

/** Applies a persisted overlay without copying growing collections per item. */
export function applyAuthoringDraftSlices(
  draft: AuthoringDraftData,
  slices: readonly ParsedAuthoringDraftSliceV1[],
): AuthoringDraftData {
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
        // A slice keeps the tag it was written with; an entry of a version
        // without operations joins the current Draft as an addition.
        if (slice.present) {
          result.entries[slice.itemKey] = withWorkshopEntryOperation(slice.value);
        } else {
          delete result.entries[slice.itemKey];
        }
        break;
      case 'style':
        if (slice.present) result.styles[slice.itemKey] = slice.value;
        else delete result.styles[slice.itemKey];
        break;
    }
  }
  return result;
}
