import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { WorkshopEntryAddition, WorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import {
  entryContentSourceKey,
  isWorkshopEntryResourceReference,
  materializeWorkshopEntryResource,
  materializeReplacement,
  type StoredResourceReference,
  type EntryContentResolver,
  type EntryContentResourceV1,
  type EntryContentSourceIdentity,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';

const MATERIALIZATION_CONCURRENCY = 8;

/** Visit a complete batch in input order before fetching the next one. */
export const readEntryContentResourcesInBatches = Effect.fn('submission.read-entry-resources')(function* <Item>(
  items: readonly Item[],
  sourceOf: (item: Item) => EntryContentSourceIdentity,
  resolver: EntryContentResolver,
  visit: (item: Item, resource: EntryContentResourceV1) => void,
) {
  for (let index = 0; index < items.length; index += MATERIALIZATION_CONCURRENCY) {
    const batch = items.slice(index, index + MATERIALIZATION_CONCURRENCY);
    const resources = yield* Effect.forEach(batch, (item) => portStep(() => resolver.read(sourceOf(item))), {
      concurrency: MATERIALIZATION_CONCURRENCY,
    });
    yield* Effect.try({
      try: () => batch.forEach((item, offset) => visit(item, resources[offset]!)),
      catch: (cause) => cause,
    });
  }
});

type InlineEntry = Readonly<{ type: string; source?: never }>;

/** Read each object once. Apply the reference's own metadata before admitting its body. */
export const materializeWorkshopEntries = Effect.fn('submission.materialize-entries')(function* <
  Entry extends InlineEntry | StoredResourceReference,
  Projected,
>(
  entries: Readonly<Record<string, Entry>>,
  carrierVersion: WorkshopEntryContentVersion,
  resolver: EntryContentResolver,
  project: (entryId: string, entry: WorkshopEntryAddition<WorkshopEntryResourceKind, 'draft'> | ReturnType<typeof materializeReplacement>) => Projected,
) {
  const sources = new Map<string, {
    source: EntryContentSourceIdentity;
    references: [string, StoredResourceReference][];
  }>();
  const materialized: Record<string, Entry | Projected> = { ...entries };
  for (const [entryId, entry] of Object.entries(entries)) {
    if (!isWorkshopEntryResourceReference(entry)) continue;
    const key = entryContentSourceKey(entry.source);
    const group = sources.get(key);
    if (group) group.references.push([entryId, entry]);
    else sources.set(key, { source: entry.source, references: [[entryId, entry]] });
  }
  yield* readEntryContentResourcesInBatches([...sources.values()], ({ source }) => source, resolver, (group, resource) => {
    for (const [entryId, reference] of group.references) {
      const native = reference.operation === 'replace'
        ? materializeReplacement(reference, resource)
        : materializeWorkshopEntryResource(reference, resource, carrierVersion);
      materialized[entryId] = project(entryId, native);
    }
  });
  return materialized as Record<string, Exclude<Entry, StoredResourceReference> | Projected>;
});
