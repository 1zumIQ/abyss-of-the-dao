'use client';

import type { ComponentProps } from 'react';
import { useMemo } from 'react';
import {
  Markdown,
  type MarkdownComponents,
} from '@daoyuan/ui/markdown';

import type {
  WorkshopAuthoringAssetDescriptorV1,
} from '@/modules/authoring/domain/editor-read-model';

import { draftAssetPreviewPath } from '../../api/asset-preview';

function normalizedAssetPath(source: string | undefined): string | null {
  if (!source) return null;
  const normalized = source.startsWith('./') ? source.slice(2) : source;
  if (
    normalized.startsWith('/')
    || normalized.includes('://')
    || normalized.includes('?')
    || normalized.includes('#')
    || normalized.split('/').includes('..')
  ) return null;
  return normalized;
}

function SafeLink({ href, children, ...props }: ComponentProps<'a'>) {
  const external = href?.startsWith('https://') || href?.startsWith('http://');
  return (
    <a
      {...props}
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  );
}

export function ReadmePreview({
  assets,
  value,
}: Readonly<{
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  value: string;
}>) {
  const assetByPath = useMemo(
    () => new Map(assets.map((asset) => [asset.path, asset])),
    [assets],
  );
  const components = useMemo<MarkdownComponents>(() => ({
    a: SafeLink,
    img: ({ src, alt }) => {
      const path = normalizedAssetPath(
        typeof src === 'string' ? src : undefined,
      );
      const asset = path ? assetByPath.get(path) : undefined;
      if (!asset) {
        return (
          <span className="c-readme__blocked" role="note">
            {alt ? `未授权图片：${alt}` : '未授权图片已隐藏'}
          </span>
        );
      }
      return (
        // Authenticated media should bypass Next's server-side image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={draftAssetPreviewPath(asset.previewTarget)}
          alt={alt ?? ''}
          width={asset.width}
          height={asset.height}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      );
    },
  }), [assetByPath]);

  return (
    value.length === 0 ? (
      <div className="c-readme__preview" aria-label="README 安全预览">
        <p className="c-readme__empty">README 尚为空。</p>
      </div>
    ) : (
      <Markdown
        className="c-readme__preview"
        components={components}
        label="README 安全预览"
        skipHtml
        source={value}
      />
    )
  );
}
