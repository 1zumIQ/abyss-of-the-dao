import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

/**
 * Domain separation of the expected-content hash a plan names for each
 * replacement target.
 */
export const WORKSHOP_TAVERN_REPLACEMENT_CONTENT_HASH_DOMAIN =
  'daoyuan.workshop.tavern.replacement-content.v1' as const;

const UTF8_ENCODER = new TextEncoder();

/**
 * The SHA-256 a plan V3 names as `contentSha256` for one replacement target:
 * the canonical expected Entry Content of that target, bound to its stable
 * identity and kind. Preview and the Tavern host each derive the expected
 * content from the same verified releases and compare this value before any
 * write, so both sides must hash through this one function. It returns the
 * platform digest's Promise; Effect callers enter it through `Effect.promise`.
 */
export function workshopReplacementContentSha256(expected: Readonly<{
  target: Readonly<{ packageId: string; entryId: string }>;
  kind: string;
  /** The merged published Entry Content, or the owner's original when no provider remains. */
  content: unknown;
}>): Promise<string> {
  return digestSha256Hex(UTF8_ENCODER.encode(canonicalizeJson({
    domain: WORKSHOP_TAVERN_REPLACEMENT_CONTENT_HASH_DOMAIN,
    target: { packageId: expected.target.packageId, entryId: expected.target.entryId },
    kind: expected.kind,
    content: expected.content,
  })));
}
