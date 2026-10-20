import 'server-only';

import {
  createWorkshopValidationWorkflowExecutionService,
} from '@/modules/validation/server/execution-runtime';

let workflowStepService:
ReturnType<typeof createWorkshopValidationWorkflowExecutionService> | undefined;

export function getWorkshopValidationWorkflowStepService() {
  // A Cloudflare Workflow step must release its Neon WebSocket before the
  // callback settles. A request-scoped shared pool otherwise keeps the
  // invocation alive until Workers classifies it as hung.
  workflowStepService ??=
    createWorkshopValidationWorkflowExecutionService(process.env);
  return workflowStepService;
}
