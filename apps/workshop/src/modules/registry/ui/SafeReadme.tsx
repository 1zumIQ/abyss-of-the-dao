import type { ComponentProps } from 'react';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkGfmModule from 'remark-gfm';
import type { PluggableList } from 'unified';

import { MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES } from '@/modules/registry/domain/contracts';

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
  return /^(?:https?:)?\/\//iu.test(href ?? '');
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
      {external ? <span className="sr-only">（在新窗口打开）</span> : null}
    </a>
  );
}

function OmittedImage({ alt }: ComponentProps<'img'>) {
  return (
    <span className="c-pub-readme__omitted-image" role="note">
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
      // The immutable WebP is already published; preserving its exact URL is
      // part of the authenticated ReleaseDocument image allowlist.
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
  type?: string;
  value?: string;
  alt?: string;
  url?: string;
  identifier?: string;
  data?: Record<string, unknown> & {
    hProperties?: Record<string, unknown>;
  };
  children?: MutableMarkdownNode[];
};

const readmeFragmentPrefix = 'readme-';

function readMarkdownHeadingText(node: MutableMarkdownNode): string {
  if (node.type === 'text' || node.type === 'inlineCode') {
    return node.value ?? '';
  }
  if (node.type === 'image') return node.alt ?? '';
  return node.children?.map(readMarkdownHeadingText).join('') ?? '';
}

function normalizeReadmeHeadingId(value: string): string {
  const normalized = value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Mark}\p{Number}\s_-]/gu, '')
    .replace(/\s/gu, '-');
  return normalized || 'section';
}

function normalizeReadmeFragmentUrl(url: string): string | undefined {
  try {
    const fragment = decodeURIComponent(url.slice(1));
    return `#${readmeFragmentPrefix}${normalizeReadmeHeadingId(fragment)}`;
  } catch {
    return undefined;
  }
}

function remarkReadmeFragments() {
  return (tree: unknown) => {
    const usedIds = new Set<string>();
    const seenDefinitionIds = new Set<string>();
    const invalidDefinitionIds = new Set<string>();
    const collectDefinitions = (node: MutableMarkdownNode): void => {
      if (node.type === 'definition' && node.identifier) {
        const identifier = node.identifier.toUpperCase();
        const isFirstDefinition = !seenDefinitionIds.has(identifier);
        seenDefinitionIds.add(identifier);
        if (
          node.url?.startsWith('#')
          && node.url.length > 1
        ) {
          const normalizedUrl = normalizeReadmeFragmentUrl(node.url);
          if (normalizedUrl) {
            node.url = normalizedUrl;
          } else {
            node.url = '';
            if (isFirstDefinition) invalidDefinitionIds.add(identifier);
          }
        }
      }
      node.children?.forEach(collectDefinitions);
    };
    const assignFragments = (
      node: MutableMarkdownNode,
    ): MutableMarkdownNode[] => {
      if (node.type === 'heading') {
        const baseId = normalizeReadmeHeadingId(readMarkdownHeadingText(node));
        let id = `${readmeFragmentPrefix}${baseId}`;
        let suffix = 1;
        while (usedIds.has(id)) {
          id = `${readmeFragmentPrefix}${baseId}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(id);
        node.data = {
          ...node.data,
          hProperties: {
            ...node.data?.hProperties,
            id,
          },
        };
      }
      if (
        node.type === 'link'
        && node.url?.startsWith('#')
        && node.url.length > 1
      ) {
        const normalizedUrl = normalizeReadmeFragmentUrl(node.url);
        if (!normalizedUrl) {
          return node.children?.flatMap(assignFragments) ?? [];
        }
        node.url = normalizedUrl;
      }
      if (
        node.type === 'linkReference'
        && node.identifier
        && invalidDefinitionIds.has(node.identifier.toUpperCase())
      ) {
        return node.children?.flatMap(assignFragments) ?? [];
      }
      if (node.children) {
        node.children = node.children.flatMap(assignFragments);
      }
      return [node];
    };
    const root = tree as MutableMarkdownNode;
    collectDefinitions(root);
    assignFragments(root);
  };
}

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

const safeReadmePlugins: PluggableList = [
  remarkGfm,
  remarkReadmeFragments,
  remarkLimitReadmeNodes,
];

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
    <div className="c-pub-readme">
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
