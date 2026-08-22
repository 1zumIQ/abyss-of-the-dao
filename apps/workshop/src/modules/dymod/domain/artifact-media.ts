export {
  DYMOD_ARTIFACT_MEDIA_TYPE,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

/** Private Blob representation; logical DYMOD identity is carried by signed metadata. */
export const DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE =
  'application/octet-stream' as const;
