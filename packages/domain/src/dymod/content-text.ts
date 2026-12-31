import { normalizedTextSchema } from '@daoyuan/schema/text';
import * as z from 'zod';

/**
 * The single owner of per-field content constraints and installation closure
 * counts. Authoring validation, publication, Tavern installability and writes,
 * Tavern observations and the Scripts runtime index all derive from these
 * values; no stage may declare its own copy, so content accepted for upload is
 * always installable and readable after installation.
 */
export const WORKSHOP_CONTENT_LIMITS = Object.freeze({
  /** Entry, Regex, card and preset names, including extension metadata. */
  name: 65_536,
  /** Worldbook content, Regex find/replace text and Tavern Helper scripts. */
  text: 6 * 1_024 * 1_024,
  /** Items per keyword or trim-string list. */
  keywords: 1_024,
  /** Unicode code points per keyword or trim string. */
  keyword: 16_384,
  /** Packages in one installation closure. */
  packages: 768,
  /** Logical entries in one installation closure. */
  entries: 10_240,
} as const);

export const WORKSHOP_CONTENT_NAME_MAX_LENGTH = WORKSHOP_CONTENT_LIMITS.name;

// Host observations remain opaque; authored content additionally requires canonical text.
export const workshopContentNameSchema = z.string().max(WORKSHOP_CONTENT_LIMITS.name);
export const workshopContentTextSchema = z.string().max(WORKSHOP_CONTENT_LIMITS.text);
export const workshopContentKeywordsSchema = z.array(
  z.string().max(WORKSHOP_CONTENT_LIMITS.keyword),
).max(WORKSHOP_CONTENT_LIMITS.keywords);

export const workshopNormalizedLabelSchema = normalizedTextSchema
  .min(1)
  .refine((value) => value === value.trim(), {
    message: 'Label must not have surrounding whitespace',
  });

export const workshopEntryTextSchema = normalizedTextSchema
  .max(WORKSHOP_CONTENT_NAME_MAX_LENGTH);

export const workshopEntryLabelSchema = workshopNormalizedLabelSchema
  .max(WORKSHOP_CONTENT_NAME_MAX_LENGTH);
