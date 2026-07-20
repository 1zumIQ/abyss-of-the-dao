import type {
  WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';

const publicationWorkflowStepServiceKey = Symbol.for(
  '@daoyuan/workshop/testing/publication-workflow-step-service',
);

export function installWorkshopPublicationWorkflowStepService(
  service: WorkshopPublicationWorkflowStepService,
): void {
  Reflect.set(globalThis, publicationWorkflowStepServiceKey, service);
}

export function resetWorkshopPublicationWorkflowStepService(): void {
  Reflect.deleteProperty(globalThis, publicationWorkflowStepServiceKey);
}

export function getWorkshopPublicationWorkflowStepService():
WorkshopPublicationWorkflowStepService {
  const service: unknown = Reflect.get(
    globalThis,
    publicationWorkflowStepServiceKey,
  );
  if (service === undefined) {
    throw new Error('Publication Workflow test step service is not installed');
  }
  return service as WorkshopPublicationWorkflowStepService;
}
