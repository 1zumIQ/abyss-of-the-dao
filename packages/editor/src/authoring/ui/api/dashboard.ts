'use client';
import {
  workshopAuthoringDashboardPageEnvelopeReaderSchema,
  type WorkshopAuthoringDashboardQueryV1,
  type WorkshopAuthoringDashboardPageV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

import { requestVersionedData } from './request';

export function getAuthoringDashboardPage(
  query: WorkshopAuthoringDashboardQueryV1,
): Promise<WorkshopAuthoringDashboardPageV1> {
  const parameters = new URLSearchParams({
    ownership: query.ownership,
    query: query.query,
    type: query.type,
    stage: query.stage,
    sort: query.sort,
    stat: query.stat,
    offset: String(query.offset),
    limit: String(query.limit),
  });
  return requestVersionedData(
    `/workshop/api/authoring/dashboard/packages?${parameters.toString()}`,
    workshopAuthoringDashboardPageEnvelopeReaderSchema,
  );
}
