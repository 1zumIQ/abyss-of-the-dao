'use client';

import type { NormalizedPrivateImageMetadataV1 } from '@daoyuan/domain/assets';
import { canonicalHttpsUrl } from '@daoyuan/domain/assets/object-url';
import { useTranslations } from '@daoyuan/i18n/react';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { memo, useMemo, type ComponentProps } from 'react';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import type { MarkdownComponents } from '@daoyuan/ui/markdown';
import { TemplateMarkdown } from '@daoyuan/ui/template-markdown';
import type { PluggableList } from 'unified';

import { remarkReuseParsedMarkdown } from '@daoyuan/domain/readme-preview/render';
import { MAX_SAFE_MARKDOWN_AST_NODES } from '@daoyuan/domain/readme-preview/limits';

function isExternalLink(href: string | undefined): boolean {
  return /^(?:https?:)?\/\//iu.test(href ?? '');
}

type SafeLinkProps = ComponentProps<'a'> & { node?: unknown };

function SafeLink({ node: _node, href, children, ...props }: SafeLinkProps) {
  const t = useTranslations(releasePresentationMessages);
  const external = isExternalLink(href);
  return (
    <a
      {...props}
      href={href}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
      {external ? <span className="sr-only">{t("opens_in_a_new_window")}</span> : null}
    </a>
  );
}

function OmittedImage({
  alt,
}: ComponentProps<'img'>) {
  const t = useTranslations(releasePresentationMessages);
  return (
    <span className="c-pub-markdown-image-note" role="note">
      {alt ? t("image_value", { value1: alt }) : t("image_hidden")}
    </span>
  );
}

type ImageDimensions = Partial<Pick<NormalizedPrivateImageMetadataV1, 'width' | 'height'>>;
type ImageIndex = Pick<ReadonlyMap<string, ImageDimensions>, 'has' | 'get'>;

export function isAllowedReadmeImageUrl(
  source: unknown,
  allowedImageUrls: Pick<ReadonlySet<string>, 'has'>,
): source is string {
  // The set lookup is cheap and rejects most sources before any URL is parsed.
  return typeof source === 'string'
    && allowedImageUrls.has(source)
    && canonicalHttpsUrl(source)?.search === '';
}

type SafeImageProps = ComponentProps<'img'> & { node?: unknown };

function createSafeImage(allowedImageUrls: ReadonlySet<string> | ImageIndex) {
  return function SafeImage({
    node: _node,
    src,
    alt,
    title,
  }: SafeImageProps) {
    if (!isAllowedReadmeImageUrl(src, allowedImageUrls)) {
      return <OmittedImage alt={alt} />;
    }

    const dimensions = 'get' in allowedImageUrls ? allowedImageUrls.get(src) : undefined;
    return (
      // The immutable WebP is already published; preserving its exact URL is
      // part of the authenticated ReleaseDocument image allowlist.
      <img
        src={src}
        width={dimensions?.width}
        height={dimensions?.height}
        alt={alt ?? ''}
        title={title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  };
}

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
  if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'templateInlineTag') {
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

/** Assign stable prefixed heading IDs and rewrite local fragment links to them. */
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
    let remaining = MAX_SAFE_MARKDOWN_AST_NODES;
    const retain = (node: MutableMarkdownNode): boolean => {
      if (remaining <= 0) return false;
      remaining -= 1;
      if (node.children) node.children = node.children.filter(retain);
      return true;
    };
    retain(tree as MutableMarkdownNode);
  };
}

interface SafeMarkdownProps {
  source: string;
  allowedImageUrls: readonly string[] | ImageIndex;
  /** Optional contextual layout class; shared Markdown owns element typography. */
  className?: string;
  /** Generate prefixed heading anchors and rewrite local fragments when specified. */
  fragmentIdPrefix?: string;
  /** The caller bounds the source by its length, so all of it shows; otherwise a node cap cuts it. */
  bounded?: boolean;
}

/**
 * Render untrusted Markdown with GFM, downgraded headings, external links in new windows, an immutable HTTPS
 * image allowlist, and an AST node cap unless the caller bounds the source. Skip raw HTML.
 */
export const SafeMarkdown = memo(function SafeMarkdown({
  allowedImageUrls,
  bounded = false,
  className,
  fragmentIdPrefix,
  source,
}: SafeMarkdownProps) {
  const components = useMemo<MarkdownComponents>(() => ({
    a: SafeLink,
    img: createSafeImage('has' in allowedImageUrls ? allowedImageUrls : new Set(allowedImageUrls)),
  }), [allowedImageUrls]);
  const remarkPlugins = useMemo<PluggableList>(() => [
    ...(typeof window === 'undefined' ? [remarkReuseParsedMarkdown] : []),
    ...(fragmentIdPrefix === undefined ? [] : [createRemarkFragmentIds(fragmentIdPrefix)]),
    ...(bounded ? [] : [remarkLimitMarkdownNodes]),
  ], [bounded, fragmentIdPrefix]);

  return (
    <TemplateMarkdown
      prepareSource={prepareTemplateMarkdown}
      className={className}
      components={components}
      remarkPlugins={remarkPlugins}
      source={source}
    />
  );
});
