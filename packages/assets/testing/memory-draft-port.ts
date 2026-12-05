import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import type { WorkshopAssetDraftPort } from '../src/server/draft-port';

type MemoryDraft = Readonly<{
  draftId: string;
  workItemId: string;
  packageRecordId: string;
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
}>;

/**
 * Authoring's answers about Drafts, held in memory for Assets suites. The
 * suites still seed the Draft rows Assets' tables reference. It takes no
 * locks: Workshop's suites bind Authoring's port and cover the lock order.
 */
export function createMemoryDraftPort() {
  const drafts = new Map<string, MemoryDraft>();
  const frozen = new Set<string>();

  const packageOf = ({ packageRecordId, packageType, ownerProfileId }: MemoryDraft) => (
    Object.freeze({ packageRecordId, packageType, ownerProfileId })
  );
  const editable = (draftId: string) => drafts.has(draftId) && !frozen.has(draftId);

  const port: WorkshopAssetDraftPort = Object.freeze({
    async readDraftPackage(_transaction, draftId) {
      const draft = drafts.get(draftId);
      return draft ? packageOf(draft) : null;
    },
    async locateDraft(_transaction, draftId) {
      const draft = drafts.get(draftId);
      return draft
        ? Object.freeze({ draftId, workItemId: draft.workItemId, packageRecordId: draft.packageRecordId })
        : null;
    },
    async lockDraftPackage(_transaction, { packageRecordId }) {
      const draft = [...drafts.values()].find((candidate) => candidate.packageRecordId === packageRecordId);
      return draft ? packageOf(draft) : null;
    },
    async lockEditableDraftWorkItem(_transaction, located, lockedPackage) {
      const draft = drafts.get(located.draftId);
      return draft?.workItemId === located.workItemId
        && draft.packageRecordId === lockedPackage.packageRecordId
        && editable(located.draftId);
    },
    async lockEditableDraftOfPackage(_transaction, { draftId, packageRecordId }) {
      return drafts.get(draftId)?.packageRecordId === packageRecordId && editable(draftId);
    },
  });

  return Object.freeze({
    port,
    add(draft: MemoryDraft) {
      drafts.set(draft.draftId, Object.freeze({ ...draft }));
    },
    /** A Submission froze the Draft. */
    freeze(draftId: string) {
      frozen.add(draftId);
    },
  });
}
