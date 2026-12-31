import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { projectSubmissionContentDataToAuthoringDraft } from '@daoyuan/editor/authoring/domain';
import { readInheritedReleaseContent, type InheritedReleaseAddress } from '@daoyuan/validation/server/release-baseline';
import * as Effect from 'effect/Effect';

import type { PersistenceResult } from './persistence';

/**
 * Reads one exact immutable release, never choosing a newer baseline. A
 * release whose sealed content cannot start a Draft is a refusal with its cause.
 */
export const readPackageReleaseDraft = Effect.fn('editor.read-package-release-draft')(function* (
  transaction: Pick<WorkshopDatabaseTransaction, 'select'>,
  target: InheritedReleaseAddress,
): Effect.fn.Return<PersistenceResult<AuthoringDraftData>, unknown> {
  const content = yield* readInheritedReleaseContent(transaction, target);
  if (!content) {
    return { ok: false, code: 'PACKAGE_RELEASE_DATA_INVALID', check: {
      reason: 'release_content_unverified', expected: { releaseId: target.baseReleaseId }, observed: {},
    } };
  }
  try {
    return { ok: true, value: projectSubmissionContentDataToAuthoringDraft(content) };
  } catch (cause) {
    return { ok: false, code: 'PACKAGE_RELEASE_DATA_INVALID', cause };
  }
});
