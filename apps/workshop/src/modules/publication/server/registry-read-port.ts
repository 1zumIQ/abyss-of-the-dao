import 'server-only';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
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
  artifactContentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
  privateStoreIdentityForEnvironment,
  publicStoreIdentityForEnvironment,
  releaseArtifactPathname,
  objectUrl: publicationObjectUrl,
  downloadUrlMatchesObjectUrl: publicationDownloadUrlMatchesObjectUrl,
});
