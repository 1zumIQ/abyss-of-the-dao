import 'server-only';

import { z } from 'zod';

import type { DraftEntryV1 } from '@/modules/content/domain';

export const resourceReferenceRewriteErrorCodeSchema = z.enum([
  'MARKDOWN_PARSE_FAILED',
  'MARKDOWN_SERIALIZE_FAILED',
  'CSS_PARSE_FAILED',
  'CSS_SERIALIZE_FAILED',
  'STYLE_ORDER_INVALID',
]);

export type ResourceReferenceRewriteErrorCode = z.infer<
  typeof resourceReferenceRewriteErrorCodeSchema
>;

const RESOURCE_REFERENCE_ERROR_MESSAGES = {
  MARKDOWN_PARSE_FAILED: 'Workshop Markdown could not be parsed',
  MARKDOWN_SERIALIZE_FAILED: 'Workshop Markdown could not be serialized',
  CSS_PARSE_FAILED: 'Workshop CSS could not be parsed',
  CSS_SERIALIZE_FAILED: 'Workshop CSS could not be serialized',
  STYLE_ORDER_INVALID: 'Workshop style order must exactly match the style files',
} as const satisfies Record<ResourceReferenceRewriteErrorCode, string>;

export class ResourceReferenceRewriteError extends Error {
  constructor(
    readonly code: ResourceReferenceRewriteErrorCode,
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
  readonly transformDestination: ResourceDestinationTransformer;
}

export interface RewrittenResourceReferences {
  readonly source: string;
  readonly changed: boolean;
}

export interface DraftResourceReferenceSources {
  readonly entries: Readonly<Record<string, DraftEntryV1>>;
  readonly readme: string | null;
  readonly styles: Readonly<Record<string, string>>;
  readonly styleOrder: readonly string[];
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

export type ResourceReferenceTextRange = Readonly<{
  start: Readonly<{ line: number; column: number }>;
  end: Readonly<{ line: number; column: number }>;
}>;

export type MarkdownResourceReference = Readonly<{
  kind: 'link' | 'image';
  destination: string;
  textRange?: ResourceReferenceTextRange;
}>;

export type MarkdownResourceInspection = Readonly<{
  references: readonly MarkdownResourceReference[];
  rawHtmlRanges: readonly ResourceReferenceTextRange[];
}>;

export type CssResourceReference = Readonly<{
  destination: string | null;
  textRange?: ResourceReferenceTextRange;
}>;

export type CssResourceInspection = Readonly<{
  references: readonly CssResourceReference[];
  importRanges: readonly ResourceReferenceTextRange[];
}>;
