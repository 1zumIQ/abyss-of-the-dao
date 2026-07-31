'use client';

import {
  workshopAuthoringDashboardSchemaV1,
  type WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain/dashboard';

import { requestData } from './request';

export function getAuthoringDashboard(): Promise<WorkshopAuthoringDashboardV1> {
  return requestData(
    '/workshop/api/authoring/dashboard',
    workshopAuthoringDashboardSchemaV1,
  );
}
