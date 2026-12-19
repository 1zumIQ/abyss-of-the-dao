import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';

import { buildPublicationArtifact } from '../src/server/artifact-builder';
import {
  createCoverOnlyPublicationArtifactTestFixture,
  hashPublicationArtifactTestValue,
  publicationArtifactTestCoverAssetId,
  publicationArtifactTestPayloadBytes,
  verifiedPublicationArtifactTestBuildPlan,
} from './artifact-fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Run in a child process under a heap limit by the artifact heap test: one
 * reference-dense entry and one long entry of prose lines with action markup.
 */
const reference = '![x](assets/a.webp)\n';
const prose = '*动作* 这是一行用于测试世界书条目内容的中文文本。\n';
const texts = [reference.repeat(16_772), prose.repeat(36_000)];

const base = createCoverOnlyPublicationArtifactTestFixture();
const source = base.submissionContent.data;
const entryIds = texts.map((_, index) => (
  `entry_01890d57-02d8-7cc1-98a1-${(0xa000 + index).toString(16).padStart(12, '0')}`
));
const data = {
  ...source,
  entries: Object.fromEntries(entryIds.map((entryId, index) => [entryId, {
    type: 'worldbook' as const,
    operation: 'add' as const,
    content: {
      displayName: `Entry ${index}`,
      worldbook: {
        ...createDymodTestWorldbook(),
        id: index,
        content: texts[index]!,
      },
      images: [],
    },
  }])),
  ordering: { ...source.ordering, worldbookOrder: entryIds },
  assets: {
    [publicationArtifactTestCoverAssetId]: {
      ...source.assets[publicationArtifactTestCoverAssetId]!,
      path: 'assets/a.webp',
    },
  },
};
const envelope = submissionContentCodec.encode(data);
const contentHash = hashPublicationArtifactTestValue(envelope);

const built = await runPromise(buildPublicationArtifact({
  ...base,
  buildPlan: verifiedPublicationArtifactTestBuildPlan({
    ...base.buildPlan.data,
    sourceLineage: { ...base.buildPlan.data.sourceLineage, contentHash },
  }),
  submissionContent: {
    data,
    envelope,
    hash: contentHash,
    payloadBytes: publicationArtifactTestPayloadBytes(envelope),
  },
}));
process.stdout.write(`${built.artifactByteLength}\n`);
