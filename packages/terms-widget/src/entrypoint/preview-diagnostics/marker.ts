/**
 * The attribute that marks Preview diagnostics elements. The Scripts build and
 * publish checks also search loader bundles for it, to keep a Preview loader out
 * of Production, so this module imports nothing.
 */
export const PREVIEW_DIAGNOSTICS_MARKER = 'data-daoyuan-term-preview-diagnostics';
