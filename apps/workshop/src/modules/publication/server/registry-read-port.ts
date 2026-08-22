import 'server-only';

import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@/modules/dymod/domain';
import {
  packageReleaseAuthoringSnapshotCodec,
  privateStoreIdentityForEnvironment,
  publicStoreIdentityForEnvironment,
  publicationDownloadUrlMatchesObjectUrl,
  publicationObjectUrl,
  releaseArtifactPathname,
} from '@/modules/publication/domain';

import { decodePersistedPublicationBuild } from './canonical';

/** Publication-owned implementation consumed by the Registry read factory. */
export const workshopRegistryPublicationReadPort = Object.freeze({
  decodeAuthoringSnapshot(persisted: unknown) {
    return packageReleaseAuthoringSnapshotCodec.decode(persisted).data;
  },
  decodeBuild(persisted: unknown, expectedHash: string) {
    return decodePersistedPublicationBuild(persisted, expectedHash).data;
  },
  artifactContentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
  privateStoreIdentityForEnvironment,
  publicStoreIdentityForEnvironment,
  releaseArtifactPathname,
  objectUrl: publicationObjectUrl,
  downloadUrlMatchesObjectUrl: publicationDownloadUrlMatchesObjectUrl,
});
