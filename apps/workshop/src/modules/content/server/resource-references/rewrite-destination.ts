import 'server-only';

import {
  formatPackageResourceReference,
  tryResolvePackageResourceReference,
} from '@/modules/content/domain';

export type RewriteResourceDestination = (destination: string) => string | null;

export function createResourceDestinationRewrite(input: {
  readonly sourcePath: string;
  readonly fromPath: string;
  readonly toPath: string | null;
}): RewriteResourceDestination {
  formatPackageResourceReference(input.sourcePath, input.fromPath);
  const replacement = input.toPath === null
    ? ''
    : formatPackageResourceReference(input.sourcePath, input.toPath);

  return (destination) => (
    tryResolvePackageResourceReference(input.sourcePath, destination) === input.fromPath
      ? replacement
      : null
  );
}
