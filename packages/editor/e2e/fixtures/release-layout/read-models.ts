import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEntryList,
} from '@daoyuan/editor/authoring/domain';

export type ReleaseLayoutFixtureSize = 'small' | 'large';

/** Each size is its own Draft, so the server can answer its reads by Draft ID alone. */
export const RELEASE_LAYOUT_DRAFT_IDS: Readonly<Record<ReleaseLayoutFixtureSize, string>> = {
  small: '019f7920-0000-7000-8000-0000000000a1',
  large: '019f7920-0000-7000-8000-0000000000a2',
};
export const RELEASE_LAYOUT_REVISION = 7;
export const RELEASE_LAYOUT_ENTRY_COUNTS: Readonly<Record<ReleaseLayoutFixtureSize, number>> = {
  small: 8,
  large: 312,
};
const validationRunId = '019f7920-0000-7000-8000-0000000000b1';

const AREAS = ['北冥', '天机阁', '万剑山', '南疆', '东海', '藏经阁', '丹鼎峰', '幽冥谷'];
const PLACES = ['内门规矩', '外门考核', '历代掌门', '禁地', '秘境入口', '灵脉分布', '宗门大比', '护山大阵'];

export function releaseLayoutEntryId(index: number): string {
  return `entry_019f7920-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
}

function releaseLayoutEntryLabel(index: number): string {
  return `${AREAS[index % AREAS.length]} · ${PLACES[Math.floor(index / AREAS.length) % PLACES.length]}`;
}

export function createReleaseLayoutEntryList(size: ReleaseLayoutFixtureSize): WorkshopAuthoringEntryList {
  return {
    draftId: RELEASE_LAYOUT_DRAFT_IDS[size],
    revision: RELEASE_LAYOUT_REVISION,
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    entries: Array.from({ length: RELEASE_LAYOUT_ENTRY_COUNTS[size] }, (_, index) => ({
      entryId: releaseLayoutEntryId(index),
      type: 'worldbook' as const,
      operation: 'add' as const,
      localId: index,
      label: releaseLayoutEntryLabel(index),
      order: index,
    })),
  };
}

export function createReleaseLayoutEditor(size: ReleaseLayoutFixtureSize): WorkshopAuthoringEditorReadModelV1 {
  const large = size === 'large';
  return {
    package: {
      packageRecordId: '019f7920-0000-7000-8000-0000000000c1',
      packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      packageType: 'mod',
      slug: 'snow',
      removedAt: null,
    },
    stage: 'draft',
    draft: {
      draftId: RELEASE_LAYOUT_DRAFT_IDS[size],
      revision: RELEASE_LAYOUT_REVISION,
      displayName: '青云宗扩展',
      frozen: false,
      updatedAt: '2026-10-13T00:00:00Z',
    },
    contentSummary: {
      dependencyCount: 2,
      conflictCount: 0,
      entryCount: RELEASE_LAYOUT_ENTRY_COUNTS[size],
      assetCount: large ? 486 : 5,
      styleCount: 2,
      hasReadme: true,
    },
    baseRelease: { releaseId: '019f7920-0000-7000-8000-0000000000d1', version: '1.1.0', publishedAt: '2026-09-01T00:00:00Z' },
    latestRelease: { releaseId: '019f7920-0000-7000-8000-0000000000d1', version: '1.1.0', publishedAt: '2026-09-01T00:00:00Z' },
    validation: large ? {
      purpose: 'draft_gate',
      validationRunId,
      revision: RELEASE_LAYOUT_REVISION,
      rulesetVersion: 'workshop-v1',
      matchesDraftRevision: true,
      staleReasons: [],
      isStale: false,
      queuedAt: '2026-10-13T00:00:00.000Z',
      status: 'completed',
      startedAt: '2026-10-13T00:00:01.000Z',
      completedAt: '2026-10-13T00:00:02.000Z',
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' },
      canSubmit: false,
    } : null,
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true,
      canValidate: true,
      canSubmit: true,
      canDeletePackage: true,
      canCreateRejectedRevision: false,
      canCreateNextVersion: false,
      canViewPrivateAssets: true,
    },
  };
}

export const releaseLayoutFindings = {
  validationRunId,
  findings: [{
    source: 'validation',
    ruleId: 'submission.schema',
    ruleVersion: '1',
    code: 'submission_schema_invalid',
    severity: 'error',
    message: 'Summary is required.',
    locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
    relatedLocators: [],
  }],
  total: 1,
  nextOffset: null,
} as const;
