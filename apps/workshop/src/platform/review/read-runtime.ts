import 'server-only';

import { createDrizzleWorkshopReviewReadOperations } from '@daoyuan/review/server/read-operations';
import { workshopValidationCatalog } from '@/platform/validation/catalog';

export const workshopReviewReadOperations = createDrizzleWorkshopReviewReadOperations(
  workshopValidationCatalog,
);
