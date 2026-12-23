/**
 * The buckets each deployment binds as `WORKSHOP_PRIVATE_OBJECTS` and
 * `WORKSHOP_PUBLIC_OBJECTS`. The bundled Registry gate reads this module, so
 * it imports nothing.
 */
export const WORKSHOP_BUCKET_NAMES = Object.freeze({
  private: Object.freeze({
    preview: 'daoyuan-workshop-preview-private',
    production: 'daoyuan-workshop-private',
  }),
  public: Object.freeze({
    preview: 'daoyuan-workshop-preview-public',
    production: 'daoyuan-workshop-public',
  }),
});
