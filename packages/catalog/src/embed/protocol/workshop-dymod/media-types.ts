/** Logical media type of a signed DYMOD artifact, independent of its storage representation. */
export const DYMOD_ARTIFACT_MEDIA_TYPE =
  'application/vnd.daoyuan.dymod+zip' as const;

/** Opaque HTTP representation used to store and transfer private DYMOD artifact bytes. */
export const DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE =
  'application/octet-stream' as const;
