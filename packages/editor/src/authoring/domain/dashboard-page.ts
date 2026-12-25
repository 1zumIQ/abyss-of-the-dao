import * as z from 'zod';
import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringDashboardStageSchemaV1,
  type WorkshopAuthoringDashboardStageV1,
} from './dashboard';

/** The Creation Center's package type filters, in the order it shows them. */
export const AUTHORING_DASHBOARD_TYPE_FILTERS = Object.freeze(['all', ...WORKSHOP_PACKAGE_TYPES] as const);

/** Its sort orders, in the order it shows them. */
export const AUTHORING_DASHBOARD_SORTS = Object.freeze(['updated', 'name'] as const);

export const workshopAuthoringDashboardQuerySchemaV1 = z.object({
  ownership: z.enum(['mine', 'others']).default('mine'),
  query: z.string().trim().transform((value) => value.normalize('NFC')).default(''),
  type: z.enum(AUTHORING_DASHBOARD_TYPE_FILTERS).default('all'),
  stage: z.union([z.literal('all'), workshopAuthoringDashboardStageSchemaV1]).default('all'),
  sort: z.enum(AUTHORING_DASHBOARD_SORTS).default('updated'),
  stat: z.enum(['all', 'owned', 'dlc', 'drafts', 'review', 'published']).default('all'),
  offset: z.coerce.number().int().nonnegative().safe().default(0),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export type WorkshopAuthoringDashboardQueryV1 = z.infer<typeof workshopAuthoringDashboardQuerySchemaV1>;
export type AuthoringDashboardStat = Exclude<WorkshopAuthoringDashboardQueryV1['stat'], 'all'>;

/**
 * What each overview stat selects: the server filters and counts by it, and a
 * menu filter outside it contradicts the stat. `published` selects packages
 * that have ever been published, which no type or stage names.
 */
export const AUTHORING_DASHBOARD_STAT_SELECTIONS: Readonly<Record<AuthoringDashboardStat, Readonly<{
  type?: WorkshopPackageType;
  stages?: readonly WorkshopAuthoringDashboardStageV1[];
}>>> = Object.freeze({
  owned: { type: 'mod' },
  dlc: { type: 'dlc' },
  drafts: { stages: ['draft', 'validating'] },
  review: { stages: ['awaiting_review'] },
  published: {},
});

export const DEFAULT_AUTHORING_DASHBOARD_QUERY = workshopAuthoringDashboardQuerySchemaV1.parse({});

/** Every field of a Dashboard request, in the order its cache key and HTTP parameters list them. */
export const AUTHORING_DASHBOARD_QUERY_FIELDS = Object.freeze([
  'ownership', 'query', 'type', 'stage', 'sort', 'stat', 'offset', 'limit',
] as const satisfies readonly (keyof WorkshopAuthoringDashboardQueryV1)[]);

/**
 * The request for a query whose search text is still as typed: the text is normalized as the server
 * parses it, so equivalent searches share one cache entry and read.
 */
export function normalizeAuthoringDashboardQuery(
  query: WorkshopAuthoringDashboardQueryV1,
): WorkshopAuthoringDashboardQueryV1 {
  const text = workshopAuthoringDashboardQuerySchemaV1.shape.query.parse(query.query);
  return text === query.query ? query : { ...query, query: text };
}

export function sameAuthoringDashboardQuery(
  left: WorkshopAuthoringDashboardQueryV1,
  right: WorkshopAuthoringDashboardQueryV1,
): boolean {
  return AUTHORING_DASHBOARD_QUERY_FIELDS.every((field) => left[field] === right[field]);
}

/** Paged Dashboard read contract. */
export const workshopAuthoringDashboardPageSchemaV1 = workshopAuthoringDashboardSchemaV1.extend({
  query: workshopAuthoringDashboardQuerySchemaV1,
  counts: workshopAuthoringDashboardSchemaV1.shape.counts.extend({
    modCount: z.number().int().nonnegative().safe(),
  }),
  pagination: z.object({
    totalCount: z.number().int().nonnegative().safe(),
  }),
});

export type WorkshopAuthoringDashboardPageV1 = z.infer<typeof workshopAuthoringDashboardPageSchemaV1>;

export const workshopAuthoringDashboardPageEnvelopeSchemaV1 = createEnvelopeSchema(1, workshopAuthoringDashboardPageSchemaV1);
export const workshopAuthoringDashboardPageEnvelopeReaderSchema = workshopAuthoringDashboardPageEnvelopeSchemaV1
  .transform(({ data }) => data);

export function createUnprovisionedAuthoringDashboardPage(
  query = DEFAULT_AUTHORING_DASHBOARD_QUERY,
): WorkshopAuthoringDashboardPageV1 {
  const dashboard = createUnprovisionedAuthoringDashboard();
  return {
    ...dashboard,
    query,
    counts: { ...dashboard.counts, modCount: 0 },
    pagination: { totalCount: 0 },
  };
}
