import 'server-only';

import {
  formatPackageResourceReference,
  tryResolvePackageResourceReference,
} from '@daoyuan/domain/mod-content';

import type { ResourceDestinationTransformer } from './contracts';

export function createResourceDestinationRewrite(input: {
  readonly sourcePath: string;
  readonly fromPath: string;
  readonly toPath: string | null;
}): ResourceDestinationTransformer {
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
