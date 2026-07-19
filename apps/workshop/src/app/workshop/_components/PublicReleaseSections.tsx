import 'server-only';

import {
  ReleaseAssetsSection,
  ReleaseEntriesSection,
  ReleaseReadmeSection,
  ReleaseRelationsSection,
} from '@/modules/registry/server-ui';

import {
  loadPublicReleaseAssets,
  loadPublicReleaseEntries,
  loadPublicReleaseReadme,
  loadPublicReleaseRelations,
} from '../_lib/public-registry';

type PublicReleaseSectionProps = Readonly<{
  packageId: string;
  version: string;
}>;

export async function PublicReleaseReadmeSection({
  packageId,
  version,
}: PublicReleaseSectionProps) {
  const readme = await loadPublicReleaseReadme(packageId, version);
  return <ReleaseReadmeSection readme={readme} />;
}

export async function PublicReleaseEntriesSection({
  packageId,
  version,
}: PublicReleaseSectionProps) {
  const projection = await loadPublicReleaseEntries(packageId, version);
  return <ReleaseEntriesSection projection={projection} />;
}

export async function PublicReleaseAssetsSection({
  packageId,
  version,
}: PublicReleaseSectionProps) {
  const projection = await loadPublicReleaseAssets(packageId, version);
  return <ReleaseAssetsSection projection={projection} />;
}

export async function PublicReleaseRelationsSection({
  packageId,
  version,
}: PublicReleaseSectionProps) {
  const projection = await loadPublicReleaseRelations(packageId, version);
  return <ReleaseRelationsSection projection={projection} />;
}
