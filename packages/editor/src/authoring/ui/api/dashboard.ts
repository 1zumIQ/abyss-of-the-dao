'use client';
import {
  workshopAuthoringDashboardEnvelopeReaderSchema,
  type WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain/dashboard';

import { requestVersionedData } from './request';

export function getAuthoringDashboard(): Promise<WorkshopAuthoringDashboardV1> {
  return requestVersionedData(
    '/workshop/api/authoring/dashboard',
    workshopAuthoringDashboardEnvelopeReaderSchema,
  );
}
