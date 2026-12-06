import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  byWorkshopEntryContentVersion,
  workshopEntryContentSchemaAt,
  workshopEntryOrderingKeysAt,
  workshopEntryOrderingShapeAt,
  workshopTaggedEntryUnion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import { draftEntryResourceReferenceMembers, workshopTaggedAuthoringEntryUnion } from '@daoyuan/domain/entry-content/resource';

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
import { entryIdSchema, WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH, WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from './primitives';
import { WORKSHOP_RELEASE_ENTRY_ID_PATTERN } from '@daoyuan/content/workshop-identity';
import { normalizedTextSchema } from '@daoyuan/schema/text';

export const AuthoringDraftSliceSchemaVersion = 4 as const;
export type AuthoringDraftSlicePersistedSchemaVersion = 1 | 2 | 3 | 4;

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
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    authoringDraftSliceEnvelopeSchemaV1,
    createEnvelopeSchema(2, authoringDraftSliceDataSchemaV1),
    createEnvelopeSchema(3, authoringDraftSliceDataSchemaV1),
    createEnvelopeSchema(4, authoringDraftSliceDataSchemaV1),
  ]),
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

function record(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input);
}

function stringArray(value: unknown, valid: (item: string) => boolean): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string' && valid(item));
}

function asciiLf(value: unknown): value is string {
  return typeof value === 'string' && /^[\p{ASCII}]*$/u.test(value) && !value.includes('\r');
}

function supportedTag(version: unknown): version is WorkshopEntryContentVersion {
  return version === 1 || version === 2 || version === 3;
}

/** Current slice envelopes whose raw strict JSON identity was already checked by storage. */
export function parseVerifiedCurrentDraftSlice(address: AuthoringDraftSliceAddressV2, input: unknown): ParsedAuthoringDraftSliceV1 | undefined {
  if (!record(input) || input.schemaVersion !== 4 || Object.keys(input).length !== 2 || !record(input.data)) return;
  const data = input.data;
  if (data.present === false && Object.keys(data).length === 1) return parseAuthoringDraftSlice(address, { present: false });
  if (data.present !== true || Object.keys(data).length !== 2 || !Object.hasOwn(data, 'value')) return;
  const { kind, itemKey } = address;
  const value = data.value;
  if (kind === 'entry' && record(value)) {
    const { contentVersion, type, content } = value;
    if (supportedTag(contentVersion) && (type === 'worldbook' || type === 'character') && Object.keys(value).length === 3) {
      const parsed = workshopEntryContentSchemaAt(contentVersion, 'draft', type).safeParse(content);
      if (parsed.success) return Object.freeze({ kind, itemKey, present: true, contentVersion, value: { type, content: parsed.data } as const });
      return;
    }
    if (supportedTag(contentVersion) && (type === 'regex' || (type === 'script' && contentVersion >= 2))) {
      const { contentVersion: _tag, ...entry } = value;
      const parsed = draftEntryResourceReferenceMembers[type].safeParse(entry);
      if (parsed.success) return Object.freeze({ kind, itemKey, present: true, contentVersion, value: parsed.data });
      return;
    }
  }
  if (kind === 'ordering' && record(value) && supportedTag(value.contentVersion)) {
    const contentVersion = value.contentVersion;
    const keys = workshopEntryOrderingKeysAt(contentVersion);
    const styles = value.styleOrder;
    if (Object.keys(value).length !== keys.length + 2 || !stringArray(styles, item => draftStylePathSchemaV1.safeParse(item).success)) return;
    const ordering: OrderingSliceValue = { styleOrder: [...styles] };
    for (const key of keys) {
      const ids = value[key];
      if (!stringArray(ids, id => WORKSHOP_RELEASE_ENTRY_ID_PATTERN.test(id))) return;
      Object.assign(ordering, { [key]: [...ids] });
    }
    return Object.freeze({ kind, itemKey: '', present: true, contentVersion, value: ordering });
  }
  if (kind === 'style' && asciiLf(value)) return Object.freeze({ kind, itemKey, present: true, value });
  if (kind === 'readme' && (value === null || asciiLf(value))) return Object.freeze({ kind, itemKey: '', present: true, value });
  if (kind === 'basic' && record(value) && Object.keys(value).length === 4 && asciiLf(value.version)
    && asciiLf(value.displayName) && value.displayName.length <= WORKSHOP_PACKAGE_TITLE_MAX_LENGTH
    && asciiLf(value.summary) && value.summary.length <= WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH) {
    const tags = basicDraftSliceValueSchemaV1.shape.tags.safeParse(value.tags);
    if (tags.success) return Object.freeze({ kind, itemKey: '', present: true,
      value: { version: value.version, displayName: value.displayName, summary: value.summary, tags: tags.data } });
  }
  if (kind === 'relations' && record(value) && Object.keys(value).length === 2) {
    const dependencies = parseAsciiRelations(value.dependencies);
    const conflicts = parseAsciiRelations(value.conflicts);
    if (dependencies && conflicts) return Object.freeze({ kind, itemKey: '', present: true, value: { dependencies, conflicts } });
  }
  if (kind === 'assets' && record(value) && !Object.keys(value).length) {
    return Object.freeze({ kind, itemKey: '', present: true, value: {} });
  }
  if (kind === 'opening_presets' && record(value) && Object.keys(value).length === 2
    && record(value.openingPresets) && !Object.keys(value.openingPresets).length
    && Array.isArray(value.openingPresetOrder) && !value.openingPresetOrder.length) {
    return Object.freeze({ kind, itemKey: '', present: true, value: { openingPresets: {}, openingPresetOrder: [] } });
  }
  return parseAuthoringDraftSlice(address, { present: true, value });
}

function parseAsciiRelations(value: unknown): Record<string, string> | undefined {
  if (!record(value)) return;
  const relations: Record<string, string> = {};
  for (const key of Object.keys(value)) {
    const range = value[key];
    if (key in Object.prototype || !key || key !== key.trim() || !asciiLf(key) || !asciiLf(range)) return;
    relations[key] = range;
  }
  return relations;
}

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
      void ignoredOpeningPresetOrder;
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
