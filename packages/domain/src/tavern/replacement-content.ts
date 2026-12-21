import type { WorkshopTavernReplacementRecordV1 } from './contracts';
import { workshopWorldbookTitle } from './worldbook';
import { directoryControllersFor, hasWorkshopDirectoryReads, workshopDirectoryController, type WorkshopDirectory } from './directory-contract';
import { DAOYUAN_CORE_ID, hasFullBuiltinDlcs } from '@daoyuan/content/workshop-identity';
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

type PoolTarget = Pick<WorkshopTavernReplacementRecordV1, 'target'> & {
  declarations: readonly WorkshopTavernReplacementRecordV1['declarations'][number][];
  content: unknown;
};
type Directory = Readonly<{ entryId: string; name: string; content: string }>;

/**
 * Both the signed result and the actual records left by reconciliation must
 * support injection. Legacy cards have no directory runtime and only require
 * the signed slots. Readers supply the generated directory data and native
 * records from their own snapshot.
 */
export function characterPoolInstallationIssues(
  coreVersion: string | undefined,
  dlcVersion: string,
  targets: readonly PoolTarget[],
  read: {
    effective(entryId: string): unknown;
    directory(uid: number): Directory | undefined;
    directoryUids: Readonly<Record<WorkshopDirectory, number>>;
    compileDirectory(kind: WorkshopDirectory, body: string): unknown;
  },
) {
  const issues: { entryId: string; reason: 'version' | 'missing' | 'template' | 'directory' | 'directory-binding' }[] = [];
  const { members, dlcPackageId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  if (coreVersion !== dlcVersion) {
    issues.push({ entryId: members[0]!.sourceEntryId, reason: 'version' });
    return issues;
  }
  const slots = new Map<string, PoolTarget>();
  for (const item of targets) {
    if (item.target.packageId === DAOYUAN_CORE_ID && item.declarations.some(d => d.packageId === dlcPackageId)) {
      slots.set(item.target.entryId, item);
    }
  }
  const full = hasFullBuiltinDlcs(coreVersion);
  function check(entryId: string, accepts: (content: unknown) => boolean) {
    const slot = slots.get(entryId);
    if (!slot) issues.push({ entryId, reason: 'missing' });
    else if (!accepts(slot.content) || (full && !accepts(read.effective(entryId)))) {
      issues.push({ entryId, reason: 'template' });
    }
  }
  for (const { entryId, reads } of directoryControllersFor(coreVersion)) {
    check(entryId, content => hasWorkshopDirectoryReads(content, reads));
  }
  for (const [index, { sourceEntryId }] of members.entries()) {
    check(sourceEntryId, content => isWorkshopCharacterPoolSlotBody(coreVersion, index, content));
  }
  if (full) {
    for (const kind of Object.keys(workshopDirectoryController.names) as WorkshopDirectory[]) {
      const record = read.directory(read.directoryUids[kind]);
      if (!record || workshopWorldbookTitle(record.name) !== workshopDirectoryController.names[kind]) {
        const entryId = record?.entryId ?? workshopDirectoryController.controllers.find(item => item.keys.includes(kind))!.entryId;
        issues.push({ entryId, reason: 'directory-binding' });
      } else if (!read.compileDirectory(kind, record.content)) {
        issues.push({ entryId: record.entryId, reason: 'directory' });
      }
    }
  }
  return issues;
}
