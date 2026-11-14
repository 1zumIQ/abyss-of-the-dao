import { z } from 'zod';
import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringDashboardStageSchemaV1,
} from './dashboard';

/** The Creation Center's package type filters, in the order it shows them. */
export const AUTHORING_DASHBOARD_TYPE_FILTERS = Object.freeze(['all', ...WORKSHOP_PACKAGE_TYPES] as const);

export const workshopAuthoringDashboardQuerySchemaV1 = z.object({
  ownership: z.enum(['mine', 'others']).default('mine'),
  query: z.string().trim().transform((value) => value.normalize('NFC')).default(''),
  type: z.enum(AUTHORING_DASHBOARD_TYPE_FILTERS).default('all'),
  stage: z.union([z.literal('all'), workshopAuthoringDashboardStageSchemaV1]).default('all'),
  sort: z.enum(['updated', 'name']).default('updated'),
  stat: z.enum(['all', 'owned', 'dlc', 'drafts', 'review', 'published']).default('all'),
  offset: z.coerce.number().int().nonnegative().safe().default(0),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export type WorkshopAuthoringDashboardQueryV1 = z.infer<typeof workshopAuthoringDashboardQuerySchemaV1>;

export const DEFAULT_AUTHORING_DASHBOARD_QUERY = workshopAuthoringDashboardQuerySchemaV1.parse({});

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
