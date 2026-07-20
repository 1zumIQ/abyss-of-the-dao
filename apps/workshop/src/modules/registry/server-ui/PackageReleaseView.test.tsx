import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  materializedExactReleaseSchemaV1,
  materializedReleaseHistorySchemaV1,
} from '@/modules/registry/server';

import { PackageReleaseView } from './PackageReleaseView';
import { PackageWithoutInstallableReleaseView } from './PackageWithoutInstallableReleaseView';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.render`;
const publisher = {
  publisherId,
  currentDisplayName: 'Render publisher',
  currentAvatarUrl: null,
} as const;
const recordId = '018f0000-0000-7000-8000-000000000001';
const sha = (value: string) => value.repeat(64);

function release(availability: 'available' | 'yanked') {
  const common = {
    packageId,
    type: 'mod',
    publisher,
    version: '1.0.0',
    displayName: 'Render release',
    summary: 'Server-rendered release facts',
    publishedAt: '2026-07-20T00:00:00.000Z',
    availability,
    contentCounts: {
      worldbook: 0,
      character: 0,
      regex: 1,
      styles: 0,
      assets: 0,
    },
    relationCounts: { dependencies: 1, conflicts: 0 },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname: `packages/${recordId}/releases/1.0.0/release-document.json`,
      sha256: sha('a'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha('b'),
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
  } as const;
  return materializedExactReleaseSchemaV1.parse(availability === 'available'
    ? {
        ...common,
        artifact: {
          ...common.artifact,
          pathname: `packages/${recordId}/releases/1.0.0/artifact.dymod`,
          downloadUrl:
            `/workshop/api/registry/packages/${encodeURIComponent(packageId)}`
            + '/releases/1.0.0/artifact',
        },
      }
    : common);
}

function history(availability: 'available' | 'yanked') {
  return materializedReleaseHistorySchemaV1.parse({
    packageId,
    type: 'mod',
    releases: [{
      version: '1.0.0',
      displayName: 'Render release',
      summary: 'Server-rendered release facts',
      publishedAt: '2026-07-20T00:00:00.000Z',
      availability,
    }],
  });
}

const sections = {
  readme: <p>README</p>,
  entries: <p>Entries</p>,
  assets: <p>Assets</p>,
  relations: <p>Relations</p>,
} as const;

describe('PackageReleaseView availability', () => {
  it('renders an install link only for an available exact release', () => {
    const html = renderToStaticMarkup(
      <PackageReleaseView
        release={release('available')}
        publisher={publisher}
        history={history('available')}
        isLatest
        {...sections}
      />,
    );

    expect(html).toContain('下载 .dymod');
    expect(html).toContain('/workshop/api/registry/packages/');
    expect(html).toContain('当前可安装');
    expect(html).not.toContain('签名密钥');
  });

  it('renders a clear read-only state and no artifact link for a yanked release', () => {
    const html = renderToStaticMarkup(
      <PackageReleaseView
        release={release('yanked')}
        publisher={publisher}
        history={history('yanked')}
        isLatest={false}
        {...sections}
      />,
    );

    expect(html).toContain('这个版本已撤回，禁止新安装');
    expect(html).toContain('页面仅保留历史说明与校验信息');
    expect(html).not.toContain('下载 .dymod');
    expect(html).not.toContain('/workshop/api/registry/packages/');
  });

  it('renders an exact-addressable shell when every release is yanked', () => {
    const html = renderToStaticMarkup(
      <PackageWithoutInstallableReleaseView
        packageId={packageId}
        type="mod"
        publisher={publisher}
        history={history('yanked')}
      />,
    );

    expect(html).toContain('没有可安装版本');
    expect(html).toContain('版本历史仍可用于只读诊断');
    expect(html).not.toContain('/artifact');
  });
});
