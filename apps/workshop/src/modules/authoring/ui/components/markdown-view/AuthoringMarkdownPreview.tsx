'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/messages';


import {
  Markdown,
  type MarkdownComponents,
} from '@daoyuan/ui/markdown';
import type { ComponentProps } from 'react';
import { memo, useDeferredValue, useMemo } from 'react';
import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/catalog/embed/protocol/workshop-dymod/markdown-link-policy';

import type {
  WorkshopAuthoringAssetDescriptorV1,
} from '@/modules/authoring/domain/editor-read-model';
import {
  tryResolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
} from '@/modules/content/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { prepareTemplateMarkdown, TemplateCodeBlock } from '@/modules/registry/ui/template-markdown';

function SafeLink({ href, children, ...props }: ComponentProps<'a'>) {
  const opensNewContext = href?.startsWith('https://') || href?.startsWith('http://');
  return (
    <a
      {...props}
      href={href}
      {...(opensNewContext ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  );
}

type AuthoringMarkdownPreviewProps = Readonly<{
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  className: string;
  emptyClassName: string;
  emptyMessage: string;
  label: string;
  value: string;
}>;

export function AuthoringMarkdownPreview(props: AuthoringMarkdownPreviewProps) {
  const deferredValue = useDeferredValue(props.value);
  return <MarkdownPreviewContent {...props} value={deferredValue} />;
}

// Keep Markdown parsing and its React tree outside the urgent input render.
const MarkdownPreviewContent = memo(function MarkdownPreviewContent({
  assets,
  className,
  emptyClassName,
  emptyMessage,
  label,
  value,
}: AuthoringMarkdownPreviewProps) {
  const translateCopy = useTranslations(messages);
  const assetByPath = useMemo(
    () => new Map(assets.map((asset) => [asset.path, asset])),
    [assets],
  );
  const template = useMemo(() => prepareTemplateMarkdown(value), [value]);
  const components = useMemo<MarkdownComponents>(() => ({
    pre: TemplateCodeBlock,
    a: ({ href, children, ...props }) => {
      if (href && isSafeWorkshopMarkdownExternalLink(href)) {
        return <SafeLink {...props} href={href}>{children}</SafeLink>;
      }
      const path = href
        ? tryResolvePackageResourceReference(
            WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
            href,
          )
        : null;
      const asset = path ? assetByPath.get(path) : undefined;
      if (!asset) {
        return (
          <span className="c-authoring-markdown-preview__blocked" role="note">
            {children}
          </span>
        );
      }
      return (
        <a
          {...props}
          href={draftAssetPreviewPath(asset.previewTarget)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
        </a>
      );
    },
    img: ({ src, alt }) => {
      const path = typeof src === 'string'
        ? tryResolvePackageResourceReference(
            WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
            src,
          )
        : null;
      const asset = path ? assetByPath.get(path) : undefined;
      if (!asset) {
        return (
          <span className="c-authoring-markdown-preview__blocked" role="note">
            {alt ? translateCopy("markdownpreviewcontent.unauthorizedImage", { value1: String(alt) }) : translateCopy("markdownpreviewcontent.unauthorizedImageHidden")}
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
  }), [assetByPath, translateCopy]);

  return value.length === 0 ? (
    <div className={`c-markdown ${className}`} aria-label={label}>
      <p className={emptyClassName}>{emptyMessage}</p>
    </div>
  ) : (
    <Markdown
      className={className}
      components={components}
      label={label}
      skipHtml
      source={template.source}
      remarkPlugins={template.remarkPlugins}
    />
  );
});
