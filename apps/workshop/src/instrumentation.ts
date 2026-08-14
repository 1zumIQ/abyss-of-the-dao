import {
  onWorkshopRequestError,
  registerWorkshopObservability,
} from '#workshop/provider/observability-server';

export const register = registerWorkshopObservability;
export const onRequestError = onWorkshopRequestError;

