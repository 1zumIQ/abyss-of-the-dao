export type WorkshopRegistryMetadataDeploymentEnvironment =
  | 'preview'
  | 'production';

export const workshopRegistryMetadataQueueNames = Object.freeze({
  preview: 'daoyuan-workshop-preview-registry-metadata',
  production: 'daoyuan-workshop-registry-metadata',
} satisfies Readonly<Record<
  WorkshopRegistryMetadataDeploymentEnvironment,
  string
>>);
