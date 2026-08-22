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

function OmittedImage({
  alt,
  fallback,
}: ComponentProps<'img'> & { fallback: string }) {
  return (
    <span className="c-pub-readme__omitted-image" role="note">
      {alt ? `图片：${alt}` : fallback}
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

function createSafeImage(
  allowedImageUrls: ReadonlySet<string>,
  hiddenImageLabel: string,
) {
  return function SafeImage({
    node: _node,
    src,
    alt,
    title,
  }: SafeImageProps) {
    if (!isAllowedReadmeImageUrl(src, allowedImageUrls)) {
      return <OmittedImage alt={alt} fallback={hiddenImageLabel} />;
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

const safeMarkdownBaseComponents: Components = {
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

function readMarkdownHeadingText(node: MutableMarkdownNode): string {
  if (node.type === 'text' || node.type === 'inlineCode') {
    return node.value ?? '';
  }
  if (node.type === 'image') return node.alt ?? '';
  return node.children?.map(readMarkdownHeadingText).join('') ?? '';
}

function normalizeMarkdownHeadingId(value: string): string {
  const normalized = value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Mark}\p{Number}\s_-]/gu, '')
    .replace(/\s/gu, '-');
  return normalized || 'section';
}

function normalizeFragmentUrl(url: string, prefix: string): string | undefined {
  try {
    const fragment = decodeURIComponent(url.slice(1));
    return `#${prefix}${normalizeMarkdownHeadingId(fragment)}`;
  } catch {
    return undefined;
  }
}

/** 为标题分配带前缀的稳定 id,并把文内 # 片段链接改写过去。 */
function createRemarkFragmentIds(fragmentIdPrefix: string) {
  return () => {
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
            const normalizedUrl = normalizeFragmentUrl(node.url, fragmentIdPrefix);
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
          const baseId = normalizeMarkdownHeadingId(readMarkdownHeadingText(node));
          let id = `${fragmentIdPrefix}${baseId}`;
          let suffix = 1;
          while (usedIds.has(id)) {
            id = `${fragmentIdPrefix}${baseId}-${suffix}`;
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
          const normalizedUrl = normalizeFragmentUrl(node.url, fragmentIdPrefix);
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
  };
}

function remarkLimitMarkdownNodes() {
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

export interface SafeMarkdownProps {
  source: string;
  allowedImageUrls: readonly string[];
  /** 包裹容器类名;排版样式由调用方选择(如 c-pub-readme)。 */
  className?: string;
  /** 设置后为标题生成带前缀的锚点 id 并改写文内片段链接。 */
  fragmentIdPrefix?: string;
  /** 无 alt 的被隐藏图片的占位文案。 */
  hiddenImageLabel?: string;
}

/**
 * 不信任 Markdown 的安全渲染: GFM + 标题降级 + 外链新窗口 +
 * 图片严格白名单(仅不可变 https 对象 URL) + AST 节点上限,跳过原始 HTML。
 */
export function SafeMarkdown({
  allowedImageUrls,
  className,
  fragmentIdPrefix,
  hiddenImageLabel = '图片已隐藏',
  source,
}: SafeMarkdownProps) {
  const allowedImageUrlSet = new Set(
    allowedImageUrls.filter(isCanonicalHttpsObjectUrl),
  );
  const components: Components = {
    ...safeMarkdownBaseComponents,
    img: createSafeImage(allowedImageUrlSet, hiddenImageLabel),
  };
  const remarkPlugins: PluggableList = fragmentIdPrefix === undefined
    ? [remarkGfm, remarkLimitMarkdownNodes]
    : [
      remarkGfm,
      createRemarkFragmentIds(fragmentIdPrefix),
      remarkLimitMarkdownNodes,
    ];

  return (
    <div className={className}>
      <ReactMarkdown
        components={components}
        remarkPlugins={remarkPlugins}
        skipHtml
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
