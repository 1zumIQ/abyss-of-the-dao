export type WorkshopRegistryMetadataDeploymentEnvironment =
  | 'preview'
  | 'production';

export const WORKSHOP_REGISTRY_METADATA_QUEUE_BINDING =
  'WORKSHOP_REGISTRY_METADATA_QUEUE' as const;

export const workshopRegistryMetadataQueueNames = Object.freeze({
  preview: 'daoyuan-workshop-preview-registry-metadata',
  production: 'daoyuan-workshop-registry-metadata',
} satisfies Readonly<Record<
  WorkshopRegistryMetadataDeploymentEnvironment,
  string
>>);
