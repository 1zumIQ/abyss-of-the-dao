import 'server-only';

import {
  entryKindLabels,
  formatBytes,
  registryReleaseAssetsApiPath,
  registryReleaseEntriesApiPath,
  type PublicReleaseAssetsV1,
  type PublicReleaseEntriesV1,
  type PublicReleaseReadmeV1,
  type PublicReleaseRelationsV1,
} from '@/modules/registry/domain';
import { RegistryBadge } from '@/modules/registry/ui';

import { SafeReadme } from './SafeReadme';

const MAX_RENDERED_RELEASE_ENTRIES = 80;
const MAX_RENDERED_RELEASE_ASSETS = 50;

export function ReleaseReadmeSection({
  readme,
}: Readonly<{ readme: PublicReleaseReadmeV1 }>) {
  return (
    <section className="c-panel" aria-labelledby="release-readme-title">
      <div className="c-panel__head">
        <h2 className="c-panel__title" id="release-readme-title">版本说明</h2>
      </div>
      <div className="c-panel__body l-stack">
        {readme.preview === null ? (
          <div className="c-empty c-pub-empty">
            <p className="c-empty__description">作者没有为这个版本提供说明。</p>
          </div>
        ) : (
          <>
            {readme.preview.length > 0 ? (
              <SafeReadme
                source={readme.preview}
                allowedImageUrls={readme.allowedImageUrls}
              />
            ) : null}
            {readme.previewTruncated ? (
              <p className="c-pub-note">
                README 较长，页面仅展示安全的块级预览。{' '}
                <a href={readme.rawUrl} target="_blank" rel="noopener noreferrer">
                  查看完整 Markdown 原文
                </a>
              </p>
            ) : (
              <p className="c-pub-note">
                <a href={readme.rawUrl} target="_blank" rel="noopener noreferrer">
                  查看 Markdown 原文
                </a>
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function ReleaseEntriesSection({
  projection,
}: Readonly<{ projection: PublicReleaseEntriesV1 }>) {
  const entries = projection.entries.slice(0, MAX_RENDERED_RELEASE_ENTRIES);
  const truncated = entries.length < projection.entries.length;
  return (
    <details className="c-pub-inventory">
      <summary>查看条目清单预览</summary>
      <ol>
        {entries.map((entry) => (
          <li key={entry.entryId}>
            <span>{entryKindLabels[entry.kind]}</span>
            <code>{entry.entryId}</code>
            <RegistryBadge tone={entry.defaultEnabled ? 'secondary' : 'outline'}>
              {entry.defaultEnabled ? '默认开启' : '默认关闭'}
            </RegistryBadge>
          </li>
        ))}
      </ol>
      {truncated ? (
        <p>
          页面最多渲染 {MAX_RENDERED_RELEASE_ENTRIES} 项。{' '}
          <a href={registryReleaseEntriesApiPath(
            projection.packageId,
            projection.version,
          )}>
            查看完整条目数据
          </a>
        </p>
      ) : null}
    </details>
  );
}

export function ReleaseAssetsSection({
  projection,
}: Readonly<{ projection: PublicReleaseAssetsV1 }>) {
  if (projection.assets.length === 0) return null;
  const assets = projection.assets.slice(0, MAX_RENDERED_RELEASE_ASSETS);
  const truncated = assets.length < projection.assets.length;
  return (
    <details className="c-pub-inventory">
      <summary>查看图片资源清单预览</summary>
      <ul>
        {assets.map((asset) => (
          <li key={asset.assetId}>
            <span>{asset.label}</span>
            <code>{asset.path}</code>
            <small>
              {asset.width} × {asset.height} · {formatBytes(asset.byteLength)}
            </small>
          </li>
        ))}
      </ul>
      {truncated ? (
        <p>
          页面最多渲染 {MAX_RENDERED_RELEASE_ASSETS} 项。{' '}
          <a href={registryReleaseAssetsApiPath(
            projection.packageId,
            projection.version,
          )}>
            查看完整资源数据
          </a>
        </p>
      ) : null}
    </details>
  );
}

export function ReleaseRelationsSection({
  projection,
}: Readonly<{ projection: PublicReleaseRelationsV1 }>) {
  return (
    <>
      <div className="c-pub-relations">
        <section>
          <h3>必需依赖</h3>
          {projection.dependencies.length > 0 ? (
            <dl>
              {projection.dependencies.map(({ targetId, range }) => (
                <div key={targetId}>
                  <dt><code>{targetId}</code></dt>
                  <dd><code>{range}</code></dd>
                </div>
              ))}
            </dl>
          ) : <p>预览中没有必需依赖。</p>}
        </section>
        <section>
          <h3>冲突内容</h3>
          {projection.conflicts.length > 0 ? (
            <dl>
              {projection.conflicts.map(({ targetId, range }) => (
                <div key={targetId}>
                  <dt><code>{targetId}</code></dt>
                  <dd><code>{range}</code></dd>
                </div>
              ))}
            </dl>
          ) : <p>预览中没有冲突声明。</p>}
        </section>
      </div>
      {projection.truncated ? (
        <p className="c-pub-note">
          关系较多，页面只展示有界预览。完整签名关系位于{' '}
          <a href={projection.completeArtifactUrl}>发布物</a>中。
        </p>
      ) : null}
    </>
  );
}
