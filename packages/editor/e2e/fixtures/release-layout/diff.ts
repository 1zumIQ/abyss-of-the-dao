import type { ReviewDiffDataV1 } from '@daoyuan/domain/content-diff';
import { projectWorkshopAuthoringDraftDiffTransport } from '@daoyuan/editor/authoring/domain';

import {
  RELEASE_LAYOUT_DRAFT_IDS,
  RELEASE_LAYOUT_ENTRY_COUNTS,
  RELEASE_LAYOUT_REVISION,
  releaseLayoutEntryId,
  releaseLayoutEntryLabel,
  type ReleaseLayoutFixtureSize,
} from './read-models';

const packageIdentity = (version: string) => ({
  type: 'mod' as const,
  id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  name: `pub_v1_${'a'.repeat(32)}.snow`,
  version,
  displayName: '青云宗扩展',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
});

function assetId(index: number) {
  return `asset_019f7920-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
}

/** The comparison of release 1.1.0 with this Draft, as the editor's diff route answers it. */
export function createReleaseLayoutDiffResponse(size: ReleaseLayoutFixtureSize) {
  const entryCount = RELEASE_LAYOUT_ENTRY_COUNTS[size];
  const imageCount = size === 'large' ? 122 : 3;
  const readme = {
    path: 'README.md' as const,
    kind: 'changed' as const,
    beforeIndex: 0,
    afterIndex: 0,
    moved: false,
    parts: [
      { kind: 'equal' as const, value: '# 青云宗扩展\n', lineCount: 1 },
      { kind: 'added' as const, value: '\n## 1.2.0\n\n补全山门与内门设定。\n', lineCount: 4 },
    ],
  };
  const styles = ['theme', 'cards'].map((name, index) => ({
    path: `assets/${name}.css`,
    kind: 'added' as const,
    beforeIndex: null,
    afterIndex: index,
    moved: false,
    parts: [{ kind: 'added' as const, value: `.${name} { color: white; }\n`, lineCount: 1 }],
  }));
  const raw: ReviewDiffDataV1 = {
    isInitialRelease: false,
    baselinePackage: packageIdentity('1.1.0'),
    currentPackage: packageIdentity('1.2.0'),
    packageChanges: [
      { kind: 'changed', pointer: '/summary', before: '东洲青云宗设定。', after: '为东洲青云宗补全山门、内门与宗门大比的设定，并加入三位可同行的弟子与他们的往事。' },
      { kind: 'added', pointer: '/tags/1', after: 'story' },
      { kind: 'changed', pointer: '/version', before: '1.1.0', after: '1.2.0' },
    ],
    relationChanges: [
      { kind: 'added', relation: 'dependency', targetId: `mod:pub_v1_${'b'.repeat(32)}.pool`, beforeRange: null, afterRange: '^1.0.0' },
      { kind: 'changed', relation: 'dependency', targetId: 'daoyuan.core', beforeRange: '^5.2.0', afterRange: '^5.7.0' },
    ],
    entryChanges: Array.from({ length: entryCount }, (_, index) => {
      const entryId = releaseLayoutEntryId(index);
      return {
        kind: 'added' as const,
        entryId,
        afterIndex: index,
        after: { entryId, type: index === 8 ? 'character' as const : 'worldbook' as const, content: {} },
      };
    }),
    assetChanges: Array.from({ length: imageCount }, (_, index) => ({
      kind: 'added' as const,
      assetId: assetId(index),
      after: {
        assetId: assetId(index),
        label: `立绘 ${index + 1}`,
        path: `assets/portraits/portrait-${index + 1}.webp`,
        blobId: `sha256:${String(index).padStart(64, 'e')}`,
      },
    })),
    readmeChange: readme,
    styleChanges: styles,
    summary: {
      packageFieldChanges: 3,
      relationChanges: 2,
      entryChanges: entryCount,
      assetChanges: imageCount,
      textFileChanges: styles.length + 1,
    },
  };
  const labels = new Map(raw.entryChanges.map(({ entryId }, index) => [entryId, releaseLayoutEntryLabel(index)]));
  return {
    schemaVersion: 2,
    data: projectWorkshopAuthoringDraftDiffTransport({
      draftId: RELEASE_LAYOUT_DRAFT_IDS[size],
      revision: RELEASE_LAYOUT_REVISION,
      baseReleaseId: '019f7920-0000-7000-8000-0000000000d1',
      diff: raw,
      entryLabel: entryId => labels.get(entryId),
    }),
  };
}
