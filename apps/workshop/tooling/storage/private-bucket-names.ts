/** The private bucket each deployment binds as `WORKSHOP_PRIVATE_OBJECTS`. */
export const WORKSHOP_PRIVATE_BUCKET_NAMES = Object.freeze({
  preview: 'daoyuan-workshop-preview-private',
  production: 'daoyuan-workshop-private',
} as const);
