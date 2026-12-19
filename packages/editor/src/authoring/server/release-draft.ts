import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { projectSubmissionContentDataToAuthoringDraft } from '@daoyuan/editor/authoring/domain';
import { readInheritedReleaseContent, type InheritedReleaseAddress } from '@daoyuan/validation/server/release-baseline';
import * as Effect from 'effect/Effect';

/** Reads one exact immutable release, never choosing a newer baseline. */
export const readPackageReleaseDraft = Effect.fn('editor.read-package-release-draft')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  target: InheritedReleaseAddress,
): Effect.fn.Return<AuthoringDraftData | null, unknown> {
  const content = yield* readInheritedReleaseContent(transaction, target);
  if (!content) return null;
  try {
    return projectSubmissionContentDataToAuthoringDraft(content);
  } catch {
    return null;
  }
});
