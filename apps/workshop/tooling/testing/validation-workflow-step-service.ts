import type { WorkshopValidationService } from '@/modules/validation/server';

export type WorkshopValidationWorkflowStepService = Pick<
  WorkshopValidationService<never>,
  'executeValidationAttempt' | 'settleValidationRun'
>;

const validationWorkflowStepServiceKey = Symbol.for(
  '@daoyuan/workshop/testing/validation-workflow-step-service',
);

export function installWorkshopValidationWorkflowStepService(
  service: WorkshopValidationWorkflowStepService,
): void {
  Reflect.set(globalThis, validationWorkflowStepServiceKey, service);
}

export function resetWorkshopValidationWorkflowStepService(): void {
  Reflect.deleteProperty(globalThis, validationWorkflowStepServiceKey);
}

export function getWorkshopValidationWorkflowStepService():
WorkshopValidationWorkflowStepService {
  const service: unknown = Reflect.get(
    globalThis,
    validationWorkflowStepServiceKey,
  );
  if (service === undefined) {
    throw new Error('Validation Workflow test step service is not installed');
  }
  return service as WorkshopValidationWorkflowStepService;
}
