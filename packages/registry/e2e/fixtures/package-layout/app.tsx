import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import type { ConsumerExactReleaseV1 } from '@daoyuan/registry/domain/public-index-query';
import type { ConsumerReleaseContentV1 } from '@daoyuan/registry/domain/release-document-presentation';
import { Button } from '@daoyuan/ui/button';
import { createWorkshopModalTestDocument } from '../../../testing/modal-asset-fixture';

import { ReleaseView } from '../../../src/ui/client/release/ReleaseView';
import { WorkshopConsumerRegistryContext, type WorkshopConsumerRegistryContextValue } from '../../../src/ui/client/session/WorkshopConsumerRegistryContext';
import { coreDependencies, fixtureInstallLabel, isCoreDependencyRange, summaries } from './values';

const parameters = new URLSearchParams(window.location.search);
const range = parameters.get('range');
const dependencies = isCoreDependencyRange(range) ? [coreDependencies[range]] : [];
const summary = parameters.get('summary') === 'link' ? summaries.link : summaries.short;
const packageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.character_01a09038b611709b8f4e3e157aa49c2d';
const coverUrl = 'data:image/webp;base64,UklGRjYDAABXRUJQVlA4ICoDAACwHQCdASqWAMgAPpFEnEulo6KhpHDpkLASCWlu3lFw5X1dmwDtY8xI7rAHygVnJ7YzErx5PidRO0Tnd9GZMfa2fyUS1vBtNOtP2mnV46OMc7/fR0kMVI49uNm0FPKdLCS3F2mWDuucv49DB94BuV9BceAiXV4qY62Fs2Zc6b8/97YP1HyWqMkNn+74Cz+ZqYLL/Oif/Co5g/hV37usJiMX7caoh0NAkdWVXi/8fmNIDJZXUZPxzIGzeQqr7hzCSqmdwCDNVlm3mpGxLiLSXaMuSx3VpBY4oITz0aHQFNcZA+FaNLRWSWL0G0aP9HKDK3ZFsXCgaRAA/vacM4j5V60T3062DtRWGuSC/FlNZQjvfOdtHkwF8FfdpDIa7XOKpKDsufs6uqcbD+Yn3xTMzzsmnXOytAChAiyrUgHFhfEDVBmpNjXmyukdcGgK1woXzrE22UX7Hcy0YNLULquzQPMlux6g+twnZiXyvfqIF+yToAd4aSpncoR/xjEZpDNNfiWPB37iu5YtYGUXFd4iQwg3FexdkKcBe5vsmn766rJSfhs3wAMPpN8VGw7Ak6EFADnAEA34V/v6/cXVCSCZBOV0zFYjCNLMpsJUIruCYbVRJyA3cvOrnMJhxtjnncsGIMEkjH+GAkYkUx1vhL3RkC0km85i6bNYeVi4MwQ9oLXY/LVvY304rW3wkEwlkGRc7+pJGajDJO02BOoh2JsDRax0PQL3hXOguaZg46zpk2HqVXiBfUEwDHdILan/DZR9u/9jspEqDm6DrX0r/PusTw02YJ5nPCUIg6TvdNnRalmUpo/JzeYCUrnOw30LsSgOhXdF0w58xKyHWuzxOw05mxVd82mLsX5cXuHYD5YQRcUADFfvs5lpNMeojty7aFOz++6hB8Zlq9SjwQbTcEN7mA6wLX2YJGfmzeo4gEAYvhmMsCsNWk1ytVumqy7KRgFay1yrMD+YYKGsStIsmFB7QMG+bEr1dE8Cc1qlvwsfrQEJAJBop8GiueOvE8lXtUygYTbTSMwbmy0eKSnjYfpffGAEAHyndmRnRXhXToAAXTuGnIiAAAUcAAAAAAA=';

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
  availability: 'available',
  contentCounts: { worldbook: 1, character: 1, regex: 0, script: 0, styles: 0, assets: 1, openingPresets: 0 },
  relationCounts: { dependencies: dependencies.length, conflicts: 0 },
  relations: { dependencies, conflicts: [], ineligibleComponentIds: [], totalCount: dependencies.length, truncated: false },
  artifact: { sha256: 'a'.repeat(64), byteLength: 3277, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
};

const entryId = 'entry_018f0000-0000-7000-8000-000000000002';
const displayName = '铸魂之材 · 工匠遗留的一箱手制器具';
const content: ConsumerReleaseContentV1 = {
  packageId,
  version: release.version,
  availability: 'available',
  readme: { preview: null, totalByteLength: 0, truncated: false, allowedImageUrls: [] },
  entries: {
    items: [
      { entryId: 'entry_018f0000-0000-7000-8000-000000000001', kind: 'character', operation: 'add', ordinal: 0, defaultEnabled: true, label: '小鲸鱼' },
      { entryId, kind: 'worldbook', operation: 'add', ordinal: 1, defaultEnabled: true, label: displayName },
    ],
    totalCount: 2,
    truncated: false,
  },
  assets: {
    items: [{ assetId: 'asset_018f0000-0000-7000-8000-000000000001', label: '封面', path: 'assets/cover.webp', blobId: `sha256:${'b'.repeat(64)}`, sha256: 'b'.repeat(64), mimeType: 'image/webp', width: 150, height: 200, byteLength: 830, url: coverUrl }],
    totalCount: 1,
    truncated: false,
  },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: release.relations,
};

const unavailable = async (): Promise<never> => { throw new Error('Unsupported Registry operation in the layout fixture.'); };
const registry: WorkshopConsumerRegistryContextValue = {
  status: 'ready',
  failureReason: null,
  registrySnapshotSource: 'current',
  consumerRegistry: { query: unavailable, collection: () => [], packageCover: () => null },
  releaseContent: {
    open: async () => content,
    matchesEntries: async () => true,
    query: async (packageId, version, view) => {
      if (view.kind !== 'entry-detail' || view.entryId !== entryId) return unavailable();
      const asset = workshopModalAssetCodecV4.encode({
        type: 'workshop', packageId, version, entryId, entryType: 'worldbook',
        document: { ...createWorkshopModalTestDocument(), displayName, images: [] },
      });
      return { kind: 'entry-detail', projection: { presentation: 'modal', packageId, version, entryId, asset, allowedImageUrls: [] } };
    },
  },
  retry: async () => true,
  copyPinnedBytesForPreview: unavailable,
  cardManifest: unavailable,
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
