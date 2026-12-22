'use client';
import {
  AUTHORING_DASHBOARD_QUERY_FIELDS,
  workshopAuthoringDashboardPageEnvelopeReaderSchema,
  type WorkshopAuthoringDashboardQueryV1,
  type WorkshopAuthoringDashboardPageV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

import { authoring, requestEnvelope } from './request';

export function getAuthoringDashboardPage(
  query: WorkshopAuthoringDashboardQueryV1,
): Promise<WorkshopAuthoringDashboardPageV1> {
  const parameters = new URLSearchParams(
    AUTHORING_DASHBOARD_QUERY_FIELDS.map((field) => [field, String(query[field])]),
  );
  return requestEnvelope(
    `/workshop/api/authoring/dashboard/packages?${parameters.toString()}`,
    workshopAuthoringDashboardPageEnvelopeReaderSchema,
    authoring('get_dashboard_page'),
  );
}
