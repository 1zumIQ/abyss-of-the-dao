import 'server-only';

import {
  getWorkshopValidationExecutionService,
} from '@/modules/validation/server/execution-runtime';

export function getWorkshopValidationWorkflowStepService() {
  return getWorkshopValidationExecutionService();
}
