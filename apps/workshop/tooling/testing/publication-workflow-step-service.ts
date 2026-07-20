import type {
  WorkshopRegistryPublicationWorkflowStepService,
  WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';

const publicationWorkflowStepServiceKey = Symbol.for(
  '@daoyuan/workshop/testing/publication-workflow-step-service',
);
const registryPublicationWorkflowStepServiceKey = Symbol.for(
  '@daoyuan/workshop/testing/registry-publication-workflow-step-service',
);

export function installWorkshopPublicationWorkflowStepService(
  service: WorkshopPublicationWorkflowStepService,
): void {
  Reflect.set(globalThis, publicationWorkflowStepServiceKey, service);
}

export function installWorkshopRegistryPublicationWorkflowStepService(
  service: WorkshopRegistryPublicationWorkflowStepService,
): void {
  Reflect.set(globalThis, registryPublicationWorkflowStepServiceKey, service);
}

export function resetWorkshopPublicationWorkflowStepService(): void {
  Reflect.deleteProperty(globalThis, publicationWorkflowStepServiceKey);
  Reflect.deleteProperty(globalThis, registryPublicationWorkflowStepServiceKey);
}

export function getWorkshopRegistryPublicationWorkflowStepService():
WorkshopRegistryPublicationWorkflowStepService {
  const service: unknown = Reflect.get(
    globalThis,
    registryPublicationWorkflowStepServiceKey,
  );
  if (service === undefined) {
    throw new Error('Registry publication Workflow test step service is not installed');
  }
  return service as WorkshopRegistryPublicationWorkflowStepService;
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
