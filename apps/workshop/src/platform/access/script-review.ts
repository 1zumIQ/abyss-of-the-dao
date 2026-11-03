import 'server-only';

import { cache } from 'react';

import { evaluateWorkshopScriptReviewAvailability } from '#workshop/provider/production-access';

/**
 * Request-scoped Script Review availability for pages. While it is off no
 * analysis is admitted or shown; earlier analysis keeps running and settling.
 */
export const readWorkshopScriptReviewAvailability = cache(evaluateWorkshopScriptReviewAvailability);
