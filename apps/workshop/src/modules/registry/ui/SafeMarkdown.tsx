'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { memo, useMemo, type ComponentProps } from 'react';
import {
  Markdown,
  type MarkdownComponents,
} from '@daoyuan/ui/markdown';
import type { PluggableList } from 'unified';

import { MAX_PUBLIC_RELEASE_README_PREVIEW_AST_NODES } from '@/modules/registry/domain/contracts';
import { prepareTemplateMarkdown, TemplateCodeBlock } from './template-markdown';

function isExternalLink(href: string | undefined): boolean {
  return /^(?:https?:)?\/\//iu.test(href ?? '');
}

type SafeLinkProps = ComponentProps<'a'> & { node?: unknown };

function SafeLink({ node: _node, href, children, ...props }: SafeLinkProps) {
  const t = useTranslations(registryMessages);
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
  fallback,
}: ComponentProps<'img'> & { fallback: string }) {
  const t = useTranslations(registryMessages);
  return (
    <span className="c-pub-markdown-image-note" role="note">
      {alt ? t("image_value", { value1: alt }) : fallback}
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
      // oxlint-disable-next-line nextjs/no-img-element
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

interface SafeMarkdownProps {
  source: string;
  allowedImageUrls: readonly string[];
  /** Optional contextual layout class; shared Markdown owns element typography. */
  className?: string;
  /** Generate prefixed heading anchors and rewrite local fragments when specified. */
  fragmentIdPrefix?: string;
  /** Placeholder for a hidden image without alt text. */
  hiddenImageLabel?: string;
}

/**
 * Render untrusted Markdown with GFM, downgraded headings, external links in new windows, an immutable HTTPS
 * image allowlist, and an AST node cap. Skip raw HTML.
 */
export const SafeMarkdown = memo(function SafeMarkdown({
  allowedImageUrls,
  className,
  fragmentIdPrefix,
  hiddenImageLabel: suppliedHiddenImageLabel,
  source,
}: SafeMarkdownProps) {
  const t = useTranslations(registryMessages);
  const hiddenImageLabel = suppliedHiddenImageLabel ?? t("image_hidden");
  const components = useMemo<MarkdownComponents>(() => {
    const allowedImageUrlSet = new Set(
      allowedImageUrls.filter(isCanonicalHttpsObjectUrl),
    );
    return {
      pre: TemplateCodeBlock,
      a: SafeLink,
      img: createSafeImage(allowedImageUrlSet, hiddenImageLabel),
    };
  }, [allowedImageUrls, hiddenImageLabel]);
  const template = useMemo(() => prepareTemplateMarkdown(source), [source]);
  const remarkPlugins = useMemo<PluggableList>(() => [
    ...template.remarkPlugins,
    ...(fragmentIdPrefix === undefined ? [] : [createRemarkFragmentIds(fragmentIdPrefix)]),
    remarkLimitMarkdownNodes,
  ], [fragmentIdPrefix, template.remarkPlugins]);

  return (
    <Markdown
      className={className}
      components={components}
      remarkPlugins={remarkPlugins}
      skipHtml
      source={template.source}
    />
  );
});
