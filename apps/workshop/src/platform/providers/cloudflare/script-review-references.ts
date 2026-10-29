import 'server-only';

import { buildScriptReviewReferenceSkillPrefix } from '@daoyuan/blob/workshop';
import {
  SCRIPT_REVIEW_REFERENCE_MANIFEST,
  SCRIPT_REVIEW_TAVERN_HELPER,
  scriptReviewReferenceManifestCodec,
  type ScriptReviewReferenceManifestV1,
} from '@daoyuan/script-review/domain/references';

/** The private prefix of the pinned Tavern Helper skill: its `SKILL.md`, resources and manifest. */
export function scriptReviewTavernHelperSkillPrefix(): string {
  return buildScriptReviewReferenceSkillPrefix(SCRIPT_REVIEW_TAVERN_HELPER.revision, SCRIPT_REVIEW_TAVERN_HELPER.skill);
}

/**
 * The manifest of a complete upload of the pinned Tavern Helper snapshot, or
 * `null` when none was uploaded, it is unreadable or names another revision.
 */
export async function readScriptReviewTavernHelperManifest(
  bucket: R2Bucket,
): Promise<ScriptReviewReferenceManifestV1 | null> {
  const object = await bucket.get(`${scriptReviewTavernHelperSkillPrefix()}${SCRIPT_REVIEW_REFERENCE_MANIFEST}`);
  if (object === null) return null;
  const decoded = scriptReviewReferenceManifestCodec.safeDecode(await object.json().catch(() => null));
  return decoded.success && decoded.data.data.revision === SCRIPT_REVIEW_TAVERN_HELPER.revision
    ? decoded.data.data
    : null;
}
