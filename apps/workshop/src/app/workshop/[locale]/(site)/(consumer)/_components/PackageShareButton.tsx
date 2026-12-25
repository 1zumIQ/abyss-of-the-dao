'use client';

import type { ComponentProps } from 'react';

import { workshopExactReleasePagePath, workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import type { ConsumerRegistryActions } from '@daoyuan/registry/action-slots';
import { ShareButton } from '@daoyuan/sharing/ui';
import { Share2 } from 'lucide-react';

type PackageShareButtonProps = ComponentProps<NonNullable<ConsumerRegistryActions['slots']['ShareAction']>>;

/** Shares a package, which follows its latest release, or one exact release. */
export function PackageShareButton({ packageId, version, title }: PackageShareButtonProps) {
  return (
    <ShareButton
      target={version === undefined ? { kind: 'package', packageId } : { kind: 'release', packageId, version }}
      title={title}
      path={version === undefined
        ? workshopPackagePagePath(packageId)
        : workshopExactReleasePagePath(packageId, version)}
      triggerClassName="c-pub-favorite"
    >
      <Share2 aria-hidden="true" />
    </ShareButton>
  );
}
