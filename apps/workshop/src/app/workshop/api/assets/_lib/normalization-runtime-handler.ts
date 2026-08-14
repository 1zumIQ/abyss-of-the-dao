import 'server-only';

import {
  getWorkshopImageAssetNormalizationRequestService,
} from '@/app/workshop/api/_lib/image-asset-normalization-runtime';

import { createWorkshopAssetHttpHandlers } from './handlers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

export const workshopAssetNormalizeUploadHandler = createWorkshopAssetHttpHandlers({
  getRequestService: getWorkshopImageAssetNormalizationRequestService,
  environment: process.env,
  reportFailure: reportWorkshopFailure,
}).normalizeUpload;
