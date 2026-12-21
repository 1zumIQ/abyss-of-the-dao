import { z } from 'zod';

const HIGH_SURROGATE_START = 0xD800;
const HIGH_SURROGATE_END = 0xDBFF;
const LOW_SURROGATE_START = 0xDC00;
const LOW_SURROGATE_END = 0xDFFF;

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= HIGH_SURROGATE_START && codeUnit <= HIGH_SURROGATE_END;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= LOW_SURROGATE_START && codeUnit <= LOW_SURROGATE_END;
}

const nativeIsWellFormed = (String.prototype as typeof String.prototype & {
  isWellFormed?: () => boolean;
}).isWellFormed;

function isAscii(value: string): boolean {
  return /^[\p{ASCII}]*$/u.test(value);
}

function hasPairedSurrogates(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);

    if (isHighSurrogate(codeUnit)) {
      const nextCodeUnit = value.charCodeAt(index + 1);
      if (!isLowSurrogate(nextCodeUnit)) return false;
      index += 1;
      continue;
    }

    if (isLowSurrogate(codeUnit)) return false;
  }

  return true;
}

const checkWellFormed: (value: string) => boolean = typeof nativeIsWellFormed === 'function'
  ? (value) => nativeIsWellFormed.call(value)
  : hasPairedSurrogates;

/** Returns true only when every UTF-16 surrogate is part of a valid pair. */
export function isWellFormedUnicode(value: string): boolean {
  return checkWellFormed(value);
}

/** A composable string boundary that rejects lone UTF-16 surrogates. */
export const wellFormedUnicodeTextSchema = z.string().refine(isWellFormedUnicode, {
  message: 'Text must be well-formed Unicode',
});

// V8 hashes longer strings by length alone, so a lookup costs at most an
// exact comparison, usually against the same string, instead of a normalization.
const NFC_EVIDENCE_MIN_LENGTH = 16 * 1024;
let nfcEvidence: Set<string> | undefined;

function isNfc(value: string): boolean {
  if (!nfcEvidence || value.length < NFC_EVIDENCE_MIN_LENGTH) return isAscii(value) || value.normalize('NFC') === value;
  if (nfcEvidence.has(value)) return true;
  const normalized = isAscii(value) || value.normalize('NFC') === value;
  if (normalized) nfcEvidence.add(value);
  return normalized;
}

/**
 * Runs one synchronous operation in which an exactly equal long text, such as
 * an unchanged body checked once per patch and again for the merged result,
 * is normalized once. Only positive results are kept, and only until the
 * outermost call returns.
 */
export function withNfcEvidence<T>(operation: () => T): T {
  if (nfcEvidence) return operation();
  nfcEvidence = new Set();
  try {
    return operation();
  } finally {
    nfcEvidence = undefined;
  }
}

export const nfcTextSchema = wellFormedUnicodeTextSchema
  .refine(isNfc, {
    message: 'Text must use NFC normalization',
  });

/** Well-formed text in Unicode NFC with LF line endings. */
export const normalizedTextSchema = nfcTextSchema
  .refine((value) => !value.includes('\r'), {
    message: 'Text must use LF line endings',
  });

/** Require the exact UTC spelling emitted by Date.toISOString, including milliseconds. */
export function parseCanonicalIsoTimestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value ? timestamp : null;
}

export const canonicalIsoTimestampSchema = z.string().refine(
  (value) => parseCanonicalIsoTimestamp(value) !== null,
  { message: 'Expected a canonical ISO timestamp' },
);

/** Canonical identity of one Workflow instance run, as its provider reports it. */
export const workflowRunIdSchema = normalizedTextSchema
  .min(1)
  .max(512)
  .refine((value) => value === value.trim(), 'Workflow run ID must be canonical');

/**
 * Orders text by unsigned UTF-16 code units (JavaScript `<`). This differs
 * from UTF-8 byte order when a supplementary-plane character meets U+E000–U+FFFF.
 */
export function compareUtf16CodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** The unit used by Zod string bounds, independent of UTF-8 byte budgets. */
export const codePointLength = z.util.codePointLength;

/** Keep a whole-code-point prefix without allocating an array for long text. */
export function truncateCodePoints(value: string, maximum: number): string {
  if (value.length <= maximum) return value;
  let end = 0;
  let count = 0;
  for (const character of value) {
    if (count >= maximum) break;
    end += character.length;
    count++;
  }
  return value.slice(0, end);
}
