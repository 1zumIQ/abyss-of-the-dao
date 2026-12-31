import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import type { ConsumerExactReleaseV1 } from '@daoyuan/registry/domain/public-index-query';
import { releaseBrowseCodec, type ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-browse';
import { Button } from '@daoyuan/ui/button';

import { ReleaseView } from '../../../src/ui/client/release/ReleaseView';
import { WorkshopConsumerRegistryContext, type WorkshopConsumerRegistryContextValue } from '../../../src/ui/client/session/WorkshopConsumerRegistryContext';
import { coreDependencies, coverUrl, fixtureInstallLabel, isCoreDependencyRange, summaries, packageId, entryId, displayName, galleryUrl, historyIdentity } from './values';

const parameters = new URLSearchParams(window.location.search);
const range = parameters.get('range');
const dependencies = isCoreDependencyRange(range) ? [coreDependencies[range]] : [];
const summary = parameters.get('summary') === 'link' ? summaries.link : summaries.short;
const release: ConsumerExactReleaseV1 = {
  packageId,
  type: 'mod',
  publisher: { publisherId: 'pub_v1_0c5522ff738afa3499f16d8a1daafe79', currentDisplayName: 'Publisher', currentAvatarUrl: null },
  version: parameters.get('version') ?? '1.0.1',
  displayName: '工坊角色：快速上传测试',
  summary: parameters.has('long')
    ? '测试用小鲸鱼。较长的作品介绍用于检查平板宽度下，文字换行后封面、安装操作和内容导航仍然完整地留在卡片内部。'.repeat(3)
    : summary,
  tags: [],
  publishedAt: '2026-10-22T12:00:00.000Z',
  availability: parameters.has('historical') ? 'yanked' : 'available',
  contentCounts: { worldbook: 1, character: 1, regex: 0, script: 0, styles: 0, assets: 1, openingPresets: 0 },
  relationCounts: { dependencies: dependencies.length, conflicts: 0 },
  relations: { dependencies, conflicts: [], ineligibleComponentIds: [], totalCount: dependencies.length, truncated: false },
  artifact: { sha256: 'a'.repeat(64), byteLength: 3277, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
};

const content: ConsumerReleaseContentV1 = {
  openingPresets: [],
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: {
    items: [
      { entryId: 'entry_018f0000-0000-7000-8000-000000000001', kind: 'character', operation: 'add', ordinal: 0, defaultEnabled: true, label: '小鲸鱼' },
      { entryId, kind: 'worldbook', operation: 'add', ordinal: 1, defaultEnabled: true, label: displayName },
    ],
    totalCount: 2,
    offset: 0, nextOffset: null,
  },
  assets: {
    items: [{ assetId: 'asset_018f0000-0000-7000-8000-000000000001', label: '封面', width: 150, height: 200, url: galleryUrl }],
    totalCount: 1,
    offset: 0, nextOffset: null,
  },
  styles: { items: [], totalCount: 0, offset: 0, nextOffset: null },
};
const identity = { ...historyIdentity, version: release.version, availability: release.availability };

const unavailable = async (): Promise<never> => { throw new Error('Unsupported Registry operation in the layout fixture.'); };
const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  consumerRegistry: {
    query: unavailable, collection: () => [], packageCover: () => null, packageName: () => null,
    releaseIdentity: () => identity,
  },
  retry: async () => true,
  copyPinnedBytesForPreview: unavailable,
};

// The Registry owns the action layout; Previewer supplies this button/status markup in the application.
function FixtureActions() {
  const { locale } = useLocale();
  return <div className="c-pub-release-actions">
    <div className="c-pub-release-actions__buttons" role="group" aria-label="Installation plan">
      <Button size="lg">{fixtureInstallLabel[locale]}</Button>
    </div>
    <p className="c-pub-action-status" role="status">{locale === 'zh' ? '未安装' : 'Not installed'}</p>
  </div>;
}

createRoot(document.getElementById('root')!).render(
  <LocaleProvider initialLocale={parameters.get('locale') === 'en' ? 'en' : 'zh'}>
    <AppRouterContext.Provider value={createFixtureAppRouter('package-layout-fixture')}>
      <WorkshopConsumerRegistryContext.Provider value={registry}>
        <ReleaseView
          initialContent={releaseBrowseCodec.encode({ ...identity, view: { kind: 'overview', projection: content } })}
          actions={<FixtureActions />}
          back={{ fallbackHref: '/workshop', label: 'Workshop' }}
          cover={{ status: 'ready', thumbnail: { url: coverUrl, width: 600, height: 800, blurDataURL: coverUrl } }}
          downloadCount={5}
          history={{ packageId, type: 'mod', releases: [release] }}
          isLatest
          release={release}
        />
      </WorkshopConsumerRegistryContext.Provider>
    </AppRouterContext.Provider>
  </LocaleProvider>,
);
