import 'server-only';

import type { ComponentProps } from 'react';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkGfmModule from 'remark-gfm';
import type { PluggableList } from 'unified';

import { MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES } from '@/modules/registry/domain';

function unwrapDefault<Value>(value: unknown): Value {
  let current = value;
  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }
  return current as Value;
}

const ReactMarkdown = unwrapDefault<typeof ReactMarkdownModule.default>(
  ReactMarkdownModule.default ?? ReactMarkdownModule,
);
const remarkGfm = unwrapDefault<typeof remarkGfmModule.default>(
  remarkGfmModule.default ?? remarkGfmModule,
);

function isExternalLink(href: string | undefined): boolean {
  return href?.startsWith('https://') === true || href?.startsWith('http://') === true;
}

type SafeLinkProps = ComponentProps<'a'> & { node?: unknown };

function SafeLink({ node: _node, href, children, ...props }: SafeLinkProps) {
  const external = isExternalLink(href);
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

function OmittedImage({ alt }: ComponentProps<'img'>) {
  return (
    <span className="c-safe-readme__omitted-image" role="note">
      {alt ? `图片：${alt}` : 'README 图片已隐藏'}
    </span>
  );
}

function isCanonicalHttpsObjectUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:'
      && parsed.username === ''
      && parsed.password === ''
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.toString() === value;
  } catch {
    return false;
  }
}

export function isAllowedReadmeImageUrl(
  source: unknown,
  allowedImageUrls: ReadonlySet<string>,
): source is string {
  return typeof source === 'string'
    && isCanonicalHttpsObjectUrl(source)
    && allowedImageUrls.has(source);
}

type SafeImageProps = ComponentProps<'img'> & { node?: unknown };

function createSafeImage(allowedImageUrls: ReadonlySet<string>) {
  return function SafeImage({
    node: _node,
    src,
    alt,
    title,
  }: SafeImageProps) {
    if (!isAllowedReadmeImageUrl(src, allowedImageUrls)) {
      return <OmittedImage alt={alt} />;
    }

    return (
      // The immutable WebP is already published; Next image optimization would
      // add a broader proxy URL instead of preserving the exact trusted object.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt ?? ''}
        title={title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  };
}

const safeReadmeBaseComponents: Components = {
  a: SafeLink,
  h1: 'h3',
  h2: 'h4',
  h3: 'h5',
  h4: 'h6',
  h5: 'h6',
  h6: 'h6',
};

type MutableMarkdownNode = {
  children?: MutableMarkdownNode[];
};

function remarkLimitReadmeNodes() {
  return (tree: unknown) => {
    let remaining = MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES;
    const retain = (node: MutableMarkdownNode): boolean => {
      if (remaining <= 0) return false;
      remaining -= 1;
      if (node.children) node.children = node.children.filter(retain);
      return true;
    };
    retain(tree as MutableMarkdownNode);
  };
}

const safeReadmePlugins: PluggableList = [remarkGfm, remarkLimitReadmeNodes];

export interface SafeReadmeProps {
  source: string;
  allowedImageUrls: readonly string[];
}

export function SafeReadme({ source, allowedImageUrls }: SafeReadmeProps) {
  const allowedImageUrlSet = new Set(
    allowedImageUrls.filter(isCanonicalHttpsObjectUrl),
  );
  const components: Components = {
    ...safeReadmeBaseComponents,
    img: createSafeImage(allowedImageUrlSet),
  };

  return (
    <div className="c-safe-readme">
      <ReactMarkdown
        components={components}
        remarkPlugins={safeReadmePlugins}
        skipHtml
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
