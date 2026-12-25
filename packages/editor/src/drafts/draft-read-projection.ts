import 'server-only';

import { inArray, sql, type SQL } from 'drizzle-orm';
import * as z from 'zod';
import { truncateCodePoints, compareUtf16CodeUnits } from '@daoyuan/schema/text';

import { authoringDraftDataSchema, type AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  normalizeWorkshopEntryOrdering,
  withWorkshopEntryOperation,
  workshopEntryKindsAt,
  isExactWorkshopOrder,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';
import {
  authoringDraftSliceAddressSchemaV2,
  authoringDraftSliceVersionSchema,
  parseAuthoringDraftSlice,
  type AuthoringDraftSliceAddressV2,
  type AuthoringDraftSlicePersistedSchemaVersion,
  type ParsedAuthoringDraftSliceV1,
} from '@daoyuan/domain/mod-content/draft-slices';
import { entryIdSchema, stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { editorEntryKind, ENTRY_LIST_LABEL_LENGTH } from '@daoyuan/editor/domain/kinds';
import { workshopAuthoringDrafts as drafts, workshopAuthoringDraftSlices as slices } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { awaitPort, declareFailures } from '@daoyuan/effect-kit/ports';

import {
  AuthoringDraftSliceIntegrityError,
  decodeAuthoringDraftSliceFromStorage,
  persistedSliceSchema,
} from './draft-slice-storage';

type FixedKind = Exclude<AuthoringDraftSliceAddressV2['kind'], 'entry' | 'style' | 'ordering'>;
export type AuthoringDraftReadSelection = Readonly<{
  fixed?: readonly FixedKind[];
  /**
   * Fixed sections a caller can show without: one that does not decode stays unset on that Draft's
   * projection alone, and the reader that edits the section still fails closed on it.
   */
  optionalFixed?: readonly FixedKind[];
  summary?: boolean;
  entryList?: boolean;
  styleList?: boolean;
  /** null selects the first ordered item; undefined leaves the body unselected. */
  entryId?: string | null;
  stylePath?: string | null;
}>;

type SectionValue<Kind extends FixedKind> = Extract<ParsedAuthoringDraftSliceV1, { kind: Kind }>['value'];

/**
 * Additions in their ordering, then replacements by binary entry ID: a
 * replacement has no ordering slot, local ID or name of its own.
 */
type EntrySummary = z.output<typeof entrySummarySchema>;
type AuthoringDraftReadEntryList = readonly Readonly<{ entryId: string } & (
  | (Extract<EntrySummary, { operation: 'add' }> & { order: number })
  | Extract<EntrySummary, { operation: 'replace' }>
)>[];
type AuthoringDraftReadStyleList = readonly Readonly<{
  path: string;
  order: number;
  byteLength: number;
}>[];
type AuthoringDraftReadSummary = Readonly<z.output<typeof summarySchema>>;

export type AuthoringDraftReadProjection = Readonly<{
  draftId: string;
  revision: number;
  basic?: SectionValue<'basic'>;
  relations?: SectionValue<'relations'>;
  readme?: SectionValue<'readme'>;
  assets?: SectionValue<'assets'>;
  openingPresets?: SectionValue<'opening_presets'>;
  summary?: AuthoringDraftReadSummary;
  entryList?: AuthoringDraftReadEntryList;
  styleList?: AuthoringDraftReadStyleList;
  entry?: Readonly<{ entryId: string; entry: AuthoringDraftData['entries'][string] }> | null;
  style?: Readonly<{ path: string; content: string }> | null;
  /** Why each optional section that did not decode is unset. */
  unreadable?: readonly AuthoringDraftSliceIntegrityError[];
}>;

const projectionContentSchema = z.object({
  fixed: z.array(z.unknown()).optional(), summary: z.unknown().optional(),
  entryList: z.unknown().optional(), styleList: z.unknown().optional(),
  ordering: z.unknown().optional(), entry: z.unknown().optional(), style: z.unknown().optional(),
});

const integerSchema = z.number().int().nonnegative().safe();
const sectionSourceSchema = z.object({
  address: authoringDraftSliceAddressSchemaV2,
  basePresent: z.boolean(),
  baseValue: z.unknown(),
  slice: persistedSliceSchema.nullable(),
});
const summarySchema = z.object({
  displayName: authoringDraftDataSchema.shape.displayName,
  dependencyCount: integerSchema,
  conflictCount: integerSchema,
  entryCount: integerSchema,
  assetCount: integerSchema,
  styleCount: integerSchema,
  hasReadme: z.boolean(),
});
const collectionItemSchema = z.object({
  itemKey: z.string(),
  present: z.boolean(),
  sliceVersion: authoringDraftSliceVersionSchema.nullable(),
  sliceRevision: integerSchema.positive().nullable(),
  value: z.unknown(),
});
const collectionSchema = z.object({ baseType: z.literal('object'), items: z.array(collectionItemSchema) });
// The SQL projection derives each entry's summary; the Editor's kind table
// owns the local ID and label paths and schemas.
const entrySummaries = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
  .map((kind) => [kind, editorEntryKind(kind).summary] as const);
const entrySummaryMembers = entrySummaries.map(([kind, { localId, label }]) => z.discriminatedUnion('operation', [
  z.object({ type: z.literal(kind), operation: z.literal('add'), localId, label }),
  z.object({ type: z.literal(kind), operation: z.literal('replace'), target: workshopEntryPatchTargetSchema }),
]));

/** `case <type> when <kind> then <value at the kind's path> … end`; a missing path is JSON null. */
function entrySummaryValue(path: (summary: typeof entrySummaries[number][1]) => readonly string[] | null): SQL {
  const branches = entrySummaries.map(([kind, summary]) => {
    const valuePath = path(summary);
    return sql`when ${kind} then ${valuePath === null ? sql`'null'::jsonb` : sql`item_value #> ${`{${valuePath.join(',')}}`}`}`;
  });
  return sql`case item_value ->> 'type' ${sql.join(branches, sql` `)} end`;
}
const entrySummarySchema = z.discriminatedUnion(
  'type',
  entrySummaryMembers as [typeof entrySummaryMembers[number], ...typeof entrySummaryMembers],
);
const styleSummarySchema = z.object({ type: z.literal('string'), byteLength: integerSchema });

function baseValue(kind: AuthoringDraftSliceAddressV2['kind'], itemKey: SQL | string = ''): SQL {
  const data = sql`${drafts.contentEnvelope} -> 'data'`;
  switch (kind) {
    case 'basic': return sql`jsonb_build_object('version', ${data} -> 'version', 'displayName', ${data} -> 'displayName', 'summary', ${data} -> 'summary', 'tags', ${data} -> 'tags')`;
    case 'relations': return sql`jsonb_build_object('dependencies', ${data} -> 'dependencies', 'conflicts', ${data} -> 'conflicts')`;
    // A Draft v3/v4 base tags its entries and entry orderings once; its
    // sections carry that tag like a slice of its version.
    case 'ordering': return sql`case when ${drafts.contentEnvelope} -> 'schemaVersion' in ('3'::jsonb, '4'::jsonb)
      then ((${data} -> 'ordering') - 'openingPresetOrder') || jsonb_build_object('contentVersion', ${data} -> 'contentVersion')
      else jsonb_build_object('worldbookOrder', ${data} #> '{ordering,worldbookOrder}', 'regexOrder', ${data} #> '{ordering,regexOrder}', 'styleOrder', ${data} #> '{ordering,styleOrder}') end`;
    case 'opening_presets': return sql`case when ${drafts.contentEnvelope} -> 'schemaVersion' = '1'::jsonb then jsonb_build_object('openingPresets', '{}'::jsonb, 'openingPresetOrder', '[]'::jsonb) else jsonb_build_object('openingPresets', ${data} -> 'openingPresets', 'openingPresetOrder', ${data} #> '{ordering,openingPresetOrder}') end`;
    case 'entry': return sql`case when ${drafts.contentEnvelope} -> 'schemaVersion' in ('3'::jsonb, '4'::jsonb)
      then ((${data} -> 'entries') -> (${itemKey})) || jsonb_build_object('contentVersion', ${data} -> 'contentVersion')
      else (${data} -> 'entries') -> (${itemKey}) end`;
    case 'style': return sql`(${data} -> 'styles') -> (${itemKey})`;
    default: return sql`${data} -> ${kind}::text`;
  }
}

function sliceCondition(kind: AuthoringDraftSliceAddressV2['kind'], itemKey: SQL | string = ''): SQL {
  return sql`${slices.draftId} = ${drafts.draftId} and ${slices.kind} = ${kind} and ${slices.itemKey} = (${itemKey})`;
}

function sourceSection(kind: AuthoringDraftSliceAddressV2['kind'], itemKey: SQL | string = ''): SQL {
  const base = baseValue(kind, itemKey);
  const hasSlice = sql`exists(select 1 from ${slices} where ${sliceCondition(kind, itemKey)})`;
  return sql`jsonb_build_object(
    'address', jsonb_build_object('kind', ${kind}::text, 'itemKey', (${itemKey})::text),
    'basePresent', case when ${hasSlice} then false else ${base} is not null end,
    'baseValue', case when ${hasSlice} then null else ${base} end,
    'slice', (select jsonb_build_object(
      'draftRevision', ${slices.draftRevision}, 'kind', ${slices.kind}, 'itemKey', ${slices.itemKey},
      'valueEnvelope', ${slices.valueEnvelope}, 'valueHash', ${slices.valueHash}, 'valueBytes', ${slices.valueBytes}
    ) from ${slices} where ${sliceCondition(kind, itemKey)})
  )`;
}

const readableSliceVersions = sql.join(
  authoringDraftSliceVersionSchema.options.map(({ value }) => sql`${String(value)}::jsonb`),
  sql`, `,
);

function readableSlice(): SQL {
  return sql`${slices.draftRevision} > 0 and ${slices.draftRevision} <= ${drafts.revision}
    and ${slices.valueEnvelope} -> 'schemaVersion' in (${readableSliceVersions})
    and jsonb_typeof(${slices.valueEnvelope} #> '{data,present}') = 'boolean'`;
}

export function currentAuthoringDraftFixedValueSql(kind: 'basic' | 'relations' | 'readme' | 'ordering' | 'assets'): SQL {
  // Existence decides the overlay: a malformed slice must not fall back to base.
  return sql`case when exists(select 1 from ${slices} where ${sliceCondition(kind)})
    then (select case when ${readableSlice()} and ${slices.valueEnvelope} #> '{data,present}' = 'true'::jsonb
      then ${slices.valueEnvelope} #> '{data,value}' end from ${slices} where ${sliceCondition(kind)})
    else ${baseValue(kind)} end`;
}

function collectionRows(kind: 'entry' | 'style'): SQL {
  const base = sql`${drafts.contentEnvelope} #> ${kind === 'entry' ? '{data,entries}' : '{data,styles}'}`;
  return sql`select base_item.key as item_key, base_item.value as item_value,
      'true'::jsonb as present, null::jsonb as slice_version, null::bigint as slice_revision
    from jsonb_each(case when jsonb_typeof(${base}) = 'object' then ${base} else '{}'::jsonb end) as base_item
    where not exists(select 1 from ${slices} where ${sliceCondition(kind, sql`base_item.key`)})
    union all select ${slices.itemKey}, ${slices.valueEnvelope} #> '{data,value}',
      ${slices.valueEnvelope} #> '{data,present}', ${slices.valueEnvelope} -> 'schemaVersion', ${slices.draftRevision}
    from ${slices} where ${slices.draftId} = ${drafts.draftId} and ${slices.kind} = ${kind}`;
}

/** The collection leaves SQL immediately. Build its JSON once without materializing an intermediate JSONB tree. */
function collectionProjection(kind: 'entry' | 'style'): SQL {
  const basePath = kind === 'entry' ? '{data,entries}' : '{data,styles}';
  // An entry of a version without operations is an addition.
  const value = kind === 'entry'
    ? sql`case when item_value ->> 'operation' = 'replace'
      then json_build_object('type', item_value -> 'type', 'operation', 'replace', 'target', item_value -> 'target')
      else json_build_object('type', item_value -> 'type', 'operation', 'add',
        'localId', ${entrySummaryValue(({ localIdPath }) => localIdPath)},
        'label', ${entrySummaryValue(({ labelPath }) => labelPath)}) end`
    : sql`json_build_object('type', jsonb_typeof(item_value), 'byteLength', case when jsonb_typeof(item_value) = 'string' then octet_length(item_value #>> '{}') end)`;
  return sql`json_build_object('baseType', jsonb_typeof(${drafts.contentEnvelope} #> ${basePath}),
    'items', (select coalesce(json_agg(json_build_object('itemKey', item_key, 'present', present,
      'sliceVersion', slice_version, 'sliceRevision', slice_revision, 'value', ${value})), '[]'::json)
      from (${collectionRows(kind)}) as current_item))`;
}

function collectionCount(kind: 'entry' | 'style'): SQL {
  const basePath = kind === 'entry' ? '{data,entries}' : '{data,styles}';
  return sql`(select case when jsonb_typeof(${drafts.contentEnvelope} #> ${basePath}) = 'object'
    and coalesce(bool_and((jsonb_typeof(present) = 'boolean' and
      (slice_revision is null or (slice_revision > 0 and slice_revision <= ${drafts.revision}
        and slice_version in (${readableSliceVersions})))) is true), true)
    then count(*) filter(where present = 'true'::jsonb)::integer end
    from (${collectionRows(kind)}) as current_item)`;
}

function objectCount(value: SQL): SQL {
  return sql`case when jsonb_typeof(${value}) = 'object' then
    (select count(*)::integer from jsonb_object_keys(${value})) end`;
}

function summaryProjection(): SQL {
  const readme = currentAuthoringDraftFixedValueSql('readme');
  const relations = currentAuthoringDraftFixedValueSql('relations');
  return sql`jsonb_build_object(
    'displayName', ${currentAuthoringDraftFixedValueSql('basic')} -> 'displayName',
    'dependencyCount', ${objectCount(sql`${relations} -> 'dependencies'`)},
    'conflictCount', ${objectCount(sql`${relations} -> 'conflicts'`)},
    'assetCount', ${objectCount(currentAuthoringDraftFixedValueSql('assets'))},
    'entryCount', ${collectionCount('entry')}, 'styleCount', ${collectionCount('style')},
    'hasReadme', case jsonb_typeof(${readme}) when 'string' then true when 'null' then false end
  )`;
}

/** Decodes one stored section. Whatever stops it is stored content no shipped reader accepts. */
function decodeSection(
  value: unknown,
  revision: number,
  baseVersion: AuthoringDraftSlicePersistedSchemaVersion,
): ParsedAuthoringDraftSliceV1 {
  try {
    const source = sectionSourceSchema.parse(value);
    if (source.slice) {
      return decodeAuthoringDraftSliceFromStorage(source.slice, revision, source.address).slice;
    }
    // Draft v1/v2 bases hold the same entry and ordering shapes as v1/v2 slices,
    // and tagged v3 base sections the shapes of v3 slices.
    return parseAuthoringDraftSlice(source.address, source.basePresent
      ? { present: true, value: source.baseValue }
      : { present: false }, baseVersion);
  } catch (cause) {
    throw cause instanceof AuthoringDraftSliceIntegrityError
      ? cause
      : new AuthoringDraftSliceIntegrityError('PROJECTION_VALUE_INVALID', { cause });
  }
}

/** A projected value outside a section, such as a summary field, that its schema refuses is stored content too. */
function unreadableProjection(raised: unknown): AuthoringDraftSliceIntegrityError | undefined {
  if (raised instanceof AuthoringDraftSliceIntegrityError) return raised;
  return raised instanceof z.ZodError
    ? new AuthoringDraftSliceIntegrityError('PROJECTION_VALUE_INVALID', { cause: raised })
    : undefined;
}

function collectionItems(value: unknown, revision: number) {
  const collection = collectionSchema.parse(value);
  for (const item of collection.items) {
    if ((item.sliceVersion === null) !== (item.sliceRevision === null)
      || (item.sliceRevision !== null && item.sliceRevision > revision)) {
      throw new AuthoringDraftSliceIntegrityError('SLICE_REVISION_INVALID');
    }
  }
  return collection.items.filter((item) => item.present);
}

function selectsOrdering(selection: AuthoringDraftReadSelection): boolean {
  return selection.entryList === true || selection.styleList === true
    || selection.entryId === null || selection.stylePath === null;
}

/** What one Draft's projected row holds; it throws where the stored content cannot be read. */
function decodeProjection(
  row: Readonly<{ draftId: string; revision: number; baseVersion: unknown; content: unknown }>,
  selection: AuthoringDraftReadSelection,
): AuthoringDraftReadProjection {
  const needsOrdering = selectsOrdering(selection);
  // A projected base section uses the slice reader of the corresponding Draft version.
  const baseVersion = authoringDraftSliceVersionSchema.parse(row.baseVersion);
  const raw = projectionContentSchema.parse(row.content);
  const result: { -readonly [Key in keyof AuthoringDraftReadProjection]: AuthoringDraftReadProjection[Key] } = {
    draftId: row.draftId, revision: row.revision,
  };
  const unreadable: AuthoringDraftSliceIntegrityError[] = [];
  const requiredFixedCount = selection.fixed?.length ?? 0;
  for (const [index, value] of (raw.fixed ?? []).entries()) {
    let section: ParsedAuthoringDraftSliceV1;
    try {
      section = decodeSection(value, row.revision, baseVersion);
    } catch (error) {
      if (index < requiredFixedCount || !(error instanceof AuthoringDraftSliceIntegrityError)) throw error;
      unreadable.push(error);
      continue;
    }
    switch (section.kind) {
      case 'basic': result.basic = section.value; break;
      case 'relations': result.relations = section.value; break;
      case 'readme': result.readme = section.value; break;
      case 'assets': result.assets = section.value; break;
      case 'opening_presets': result.openingPresets = section.value; break;
    }
  }
  if (unreadable.length > 0) result.unreadable = unreadable;
  if (selection.summary) result.summary = summarySchema.parse(raw.summary);
  let ordering: AuthoringDraftData['ordering'] | undefined;
  if (needsOrdering) {
    const section = decodeSection(raw.ordering, row.revision, baseVersion);
    if (section.kind !== 'ordering') throw new TypeError('Expected the selected Draft ordering');
    ordering = normalizeWorkshopEntryOrdering({ ...section.value, openingPresetOrder: [] });
  }
  if (selection.entryList) {
    const additions = new Map<string, Extract<EntrySummary, { operation: 'add' }>>();
    const replacements: AuthoringDraftReadEntryList[number][] = [];
    for (const item of collectionItems(raw.entryList, row.revision)) {
      const entryId = entryIdSchema.parse(item.itemKey);
      const entry = entrySummarySchema.parse(item.value);
      if (entry.operation === 'add') additions.set(entryId, entry);
      else replacements.push({ entryId, ...entry });
    }
    // Consume the additions in their native order. A missing or repeated ID
    // cannot be consumed, and no unordered addition may be left over.
    const entries: AuthoringDraftReadEntryList[number][] = [];
    const localIds = new Set<string | number>();
    for (const key of WORKSHOP_ENTRY_ORDERING_KEYS) {
      for (const entryId of ordering![key]) {
        const entry = additions.get(entryId);
        if (!entry) throw new AuthoringDraftSliceIntegrityError('PROJECTION_ORDER_INVALID');
        additions.delete(entryId);
        if (workshopEntryOrderingKey(entry.type) !== key) {
          throw new AuthoringDraftSliceIntegrityError('PROJECTION_ENTRY_TYPE_MISMATCH');
        }
        if (entry.localId !== null) {
          if (localIds.has(entry.localId)) throw new AuthoringDraftSliceIntegrityError('PROJECTION_ENTRY_IDENTITY_DUPLICATE');
          localIds.add(entry.localId);
        }
        entries.push({ entryId, ...entry, label: truncateCodePoints(entry.label, ENTRY_LIST_LABEL_LENGTH), order: entries.length });
      }
    }
    if (additions.size) throw new AuthoringDraftSliceIntegrityError('PROJECTION_ORDER_INVALID');
    // Replacements have no ordering slot and follow additions by binary ID.
    replacements.sort((a, b) => compareUtf16CodeUnits(a.entryId, b.entryId));
    result.entryList = entries.concat(replacements);
  }
  if (selection.styleList) {
    const styles = new Map(collectionItems(raw.styleList, row.revision).map((item) => [
      stylePathSchemaV1.parse(item.itemKey), styleSummarySchema.parse(item.value),
    ]));
    if (!isExactWorkshopOrder(ordering!.styleOrder, [...styles.keys()])) {
      throw new AuthoringDraftSliceIntegrityError('PROJECTION_ORDER_INVALID');
    }
    result.styleList = ordering!.styleOrder.map((path, order) => ({ path, order, byteLength: styles.get(path)!.byteLength }));
  }
  if (selection.entryId !== undefined) {
    const section = raw.entry === null ? null : decodeSection(raw.entry, row.revision, baseVersion);
    if (section !== null && section.kind !== 'entry') throw new TypeError('Expected the selected Draft entry');
    // A section of a version without operations is an addition of the current Draft.
    result.entry = section?.present
      ? {
        entryId: section.itemKey,
        entry: withWorkshopEntryOperation(section.value),
      }
      : null;
  }
  if (selection.stylePath !== undefined) {
    const section = raw.style === null ? null : decodeSection(raw.style, row.revision, baseVersion);
    if (section !== null && section.kind !== 'style') throw new TypeError('Expected the selected Draft style');
    result.style = section?.present ? { path: section.itemKey, content: section.value } : null;
  }
  return result;
}

/**
 * Reads only requested UI content. Callers own authorization and a read snapshot.
 * Full materialization remains the write/execution integrity boundary; summaries
 * validate their projected fields, rather than hashing unselected bodies.
 */
export const readAuthoringDraftProjections = Effect.fn('editor.read-authoring-draft-projections')(function* (
  transaction: WorkshopDatabaseTransaction,
  draftIds: readonly string[],
  selection: AuthoringDraftReadSelection,
): Effect.fn.Return<ReadonlyMap<string, AuthoringDraftReadProjection>, unknown> {
  if (draftIds.length === 0) return new Map<string, AuthoringDraftReadProjection>();
  const columns: SQL[] = [];
  const needsOrdering = selectsOrdering(selection);
  const fixed = [...selection.fixed ?? [], ...selection.optionalFixed ?? []];
  if (fixed.length) columns.push(sql`'fixed', jsonb_build_array(${sql.join(fixed.map((kind) => sourceSection(kind)), sql`, `)})`);
  if (selection.summary) columns.push(sql`'summary', ${summaryProjection()}`);
  if (selection.entryList) columns.push(sql`'entryList', ${collectionProjection('entry')}`);
  if (selection.styleList) columns.push(sql`'styleList', ${collectionProjection('style')}`);
  if (needsOrdering) columns.push(sql`'ordering', ${sourceSection('ordering')}`);
  if (selection.entryId !== undefined) {
    const key = selection.entryId === null
      ? sql`coalesce(${sql.join(WORKSHOP_ENTRY_ORDERING_KEYS.map((orderingKey) => (
        sql`${currentAuthoringDraftFixedValueSql('ordering')} #>> '{${sql.raw(orderingKey)},0}'`
      )), sql`, `)},
        (select item_key from (${collectionRows('entry')}) as current_entry
          where present = 'true'::jsonb and item_value ->> 'operation' = 'replace'
          order by item_key collate "C" limit 1))`
      : sql`${entryIdSchema.parse(selection.entryId)}::text`;
    columns.push(sql`'entry', case when ${key} is not null then ${sourceSection('entry', key)} end`);
  }
  if (selection.stylePath !== undefined) {
    const key = selection.stylePath === null ? sql`${currentAuthoringDraftFixedValueSql('ordering')} #>> '{styleOrder,0}'` : sql`${stylePathSchemaV1.parse(selection.stylePath)}::text`;
    columns.push(sql`'style', case when ${key} is not null then ${sourceSection('style', key)} end`);
  }
  const rows = yield* awaitPort(transaction.select({
    draftId: drafts.draftId,
    revision: drafts.revision,
    baseVersion: sql<unknown>`${drafts.contentEnvelope} -> 'schemaVersion'`,
    content: sql<unknown>`json_build_object(${sql.join(columns, sql`, `)})`,
  }).from(drafts).where(inArray(drafts.draftId, [...draftIds])));

  return yield* declareFailures(Effect.try({
    try: () => new Map(rows.map((row) => [row.draftId, decodeProjection(row, selection)])),
    catch: (cause) => cause,
  }), unreadableProjection);
});
