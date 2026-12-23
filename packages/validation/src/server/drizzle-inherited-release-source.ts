import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { projectInheritedReleaseValidationSources } from './inherited-release-source';
import { readInheritedReleaseContent, type InheritedReleaseAddress } from './release-baseline';

/** Admission locks the release and checks the Draft's references in the same transaction. */
export const loadInheritedReleaseValidationProjection = Effect.fn('validation.load-inherited-release-validation-projection')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: InheritedReleaseAddress & Readonly<{
    blobEnvironment: PackageReleaseEnvironment;
    draft: Parameters<typeof projectInheritedReleaseValidationSources>[2];
  }>,
) {
  const content = yield* readInheritedReleaseContent(transaction, input, input.blobEnvironment);
  return content && projectInheritedReleaseValidationSources(input.baseReleaseId, content, input.draft);
});
