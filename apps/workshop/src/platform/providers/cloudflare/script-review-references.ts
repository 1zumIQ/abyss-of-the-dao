import 'server-only';

import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import {
  SCRIPT_REVIEW_SDK_CONTRACT,
  SCRIPT_REVIEW_SDK_MANIFEST,
  scriptReviewSdkManifestCodec,
  type ScriptReviewSdkManifestV1,
} from '@daoyuan/script-review/domain/references';

/** The private key of one object of a published review SDK commit. */
export function scriptReviewSdkObjectKey(revision: string, path: string): string {
  return `${buildScriptReviewReferencePrefix(revision)}${path}`;
}

/**
 * The manifest of a complete publication of an SDK commit, or `null` when none
 * was published, it is unreadable, or it needs another Workshop contract.
 */
export async function readScriptReviewSdkManifest(
  bucket: R2Bucket,
  revision: string,
): Promise<ScriptReviewSdkManifestV1 | null> {
  const object = await bucket.get(scriptReviewSdkObjectKey(revision, SCRIPT_REVIEW_SDK_MANIFEST));
  if (object === null) return null;
  const decoded = scriptReviewSdkManifestCodec.safeDecode(await object.json().catch(() => null));
  return decoded.success
    && decoded.data.data.revision === revision
    && decoded.data.data.contract === SCRIPT_REVIEW_SDK_CONTRACT
    ? decoded.data.data
    : null;
}
