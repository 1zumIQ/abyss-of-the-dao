import 'server-only';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import type { StoredResourceReference } from '@daoyuan/domain/entry-content/resource';

const RESOURCE_REFERENCE_ERROR_MESSAGES = {
  MARKDOWN_PARSE_FAILED: 'Workshop Markdown could not be parsed',
  MARKDOWN_SERIALIZE_FAILED: 'Workshop Markdown could not be serialized',
  CSS_PARSE_FAILED: 'Workshop CSS could not be parsed',
  CSS_IMPORT_FORBIDDEN: 'Published stylesheets cannot import CSS',
  CSS_SERIALIZE_FAILED: 'Workshop CSS could not be serialized',
  RESOURCE_SIZE_EXCEEDED: 'Workshop rewritten resources exceed the file size limit',
} as const;

export class ResourceReferenceRewriteError extends Error {
  constructor(
    readonly code: keyof typeof RESOURCE_REFERENCE_ERROR_MESSAGES,
    options?: ErrorOptions,
  ) {
    super(RESOURCE_REFERENCE_ERROR_MESSAGES[code], options);
    this.name = 'ResourceReferenceRewriteError';
  }
}

export interface RewriteResourceReferencesInput {
  readonly source: string;
  readonly sourcePath: string;
  readonly fromPath: string;
  readonly toPath: string | null;
}

/**
 * Returns a replacement destination, or `null` when the AST node should be
 * preserved. Callers may throw a domain-specific error to fail the complete
 * transformation without exposing a partially serialized document.
 */
export type ResourceDestinationTransformer = (
  destination: string,
) => string | null;

export interface TransformResourceReferencesInput {
  readonly source: string;
  /** Compilation also checks inline source maps and refuses imports. */
  readonly forPublication?: boolean;
  readonly transformDestination: ResourceDestinationTransformer;
  /** Stop expansion before an oversized output is serialized. */
  readonly maxBytes?: number;
}

/** Reports whether each destination is used by a link or an image. */
export type MarkdownResourceDestinationTransformer = (
  destination: string,
  kind: 'link' | 'image',
) => string | null;

export interface TransformMarkdownResourceReferencesInput {
  readonly source: string;
  readonly onRawHtml?: () => void;
  readonly transformDestination: MarkdownResourceDestinationTransformer;
  /** Stop expansion before an oversized output is serialized. */
  readonly maxBytes?: number;
}

export function assertResourceReferenceBytes(byteLength: number, maxBytes: number | undefined): void {
  if (maxBytes !== undefined && byteLength > maxBytes) {
    throw new ResourceReferenceRewriteError('RESOURCE_SIZE_EXCEEDED');
  }
}

export interface RewrittenResourceReferences {
  readonly source: string;
  readonly changed: boolean;
}

export interface DraftResourceReferenceSources {
  /** Regex/script references hold no Markdown and are skipped. */
  readonly entries: Readonly<Record<string, WorkshopDraftEntry | StoredResourceReference>>;
  readonly readme: string | null;
  readonly styles: Readonly<Record<string, string>>;
}

export interface RewriteDraftResourceReferencesMutation {
  readonly fromPath: string;
  readonly toPath: string | null;
}

export interface RewrittenDraftResourceReferences {
  readonly entryContents: Record<string, string>;
  readonly readme: string | null;
  readonly styles: Record<string, string>;
  readonly changed: boolean;
}
