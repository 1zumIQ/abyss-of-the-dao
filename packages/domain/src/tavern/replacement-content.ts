import { workshopDirectoryController, hasWorkshopDirectoryReads } from './directory-contract';
import { DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { isWorkshopCharacterPoolSlotBody, WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from './character-regex-contract';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { encodeCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';

/**
 * Domain separation of the expected-content hash a plan names for each
 * replacement target.
 */
export const WORKSHOP_TAVERN_REPLACEMENT_CONTENT_HASH_DOMAIN =
  'daoyuan.workshop.tavern.replacement-content.v1' as const;

type ExpectedContent = Readonly<{
  target: Readonly<{ packageId: string; entryId: string }>;
  kind: string;
  /** The merged published Entry Content, or the owner's original when no provider remains. */
  content: unknown;
}>;

/**
 * The SHA-256 a plan V3 names as `contentSha256` for one replacement target:
 * the canonical expected Entry Content of that target, bound to its stable
 * identity and kind. Preview and the Tavern host each derive the expected
 * content from the same verified releases and compare this value before any
 * write, so both sides must hash through this one function. It returns the
 * platform digest's Promise; Effect callers enter it through `Effect.promise`.
 */
export function workshopReplacementContentSha256(expected: ExpectedContent): Promise<string> {
  return startWorkshopReplacementDigest(expected).sha256;
}

/** The preview queue accounts for the exact input to the digest already in flight. */
export function startWorkshopReplacementDigest(expected: ExpectedContent) {
  const bytes = encodeCanonicalJsonBytes({
    domain: WORKSHOP_TAVERN_REPLACEMENT_CONTENT_HASH_DOMAIN,
    target: { packageId: expected.target.packageId, entryId: expected.target.entryId },
    kind: expected.kind,
    content: expected.content,
  });
  return { byteLength: bytes.byteLength, sha256: digestSha256Hex(bytes) };
}

/** Preview and preflight check the selected DLC against the same pinned card and merged slots. */
export function characterPoolSlotIssues<T extends {
  target: { packageId: string; entryId: string };
  declarations: readonly { packageId: string }[];
  content: unknown;
}>(
  coreVersion: string | undefined,
  dlcVersion: string,
  targets: readonly T[],
) {
  const issues: { entryId: string; reason: 'version' | 'missing' | 'template' }[] = [];
  const { members, dlcPackageId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  if (coreVersion !== dlcVersion) {
    issues.push({ entryId: members[0]!.sourceEntryId, reason: 'version' });
    return issues;
  }
  // A restore or another package's patch cannot stand in for the DLC's own declaration.
  const slots = new Map<string, T>();
  for (const item of targets) {
    if (item.target.packageId === DAOYUAN_CORE_ID && item.declarations.some(d => d.packageId === dlcPackageId)) {
      slots.set(item.target.entryId, item);
    }
  }
  if (coreVersion === workshopDirectoryController.version) {
    for (const { entryId, reads } of workshopDirectoryController.controllers) {
      const controller = slots.get(entryId);
      if (!controller || !hasWorkshopDirectoryReads(controller.content, reads)) {
        issues.push({ entryId, reason: controller ? 'template' : 'missing' });
      }
    }
  }
  for (const [index, { sourceEntryId: entryId }] of members.entries()) {
    const body = slots.get(entryId)?.content;
    if (body === undefined || body === null) {
      issues.push({ entryId, reason: 'missing' });
    } else if (!isWorkshopCharacterPoolSlotBody(coreVersion, index, body)) {
      issues.push({ entryId, reason: 'template' });
    }
  }
  return issues;
}
