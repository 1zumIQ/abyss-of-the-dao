'use client';

import {
  workshopAuthoringDashboardEnvelopeReaderSchema,
  type WorkshopAuthoringDashboardV2,
} from '@/modules/authoring/domain/dashboard';

import { requestVersionedData } from './request';

export function getAuthoringDashboard(): Promise<WorkshopAuthoringDashboardV2> {
  return requestVersionedData(
    '/workshop/api/authoring/dashboard',
    workshopAuthoringDashboardEnvelopeReaderSchema,
  );
}
