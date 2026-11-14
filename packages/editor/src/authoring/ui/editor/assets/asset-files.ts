'use client';

import { messages } from '../messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetPathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

/** Supported image types are shared by file-input accept, drag-and-drop, and paste. */
export const WORKSHOP_IMAGE_ACCEPT = WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES.join(',');

const ACCEPTED_TYPES: ReadonlySet<string> = new Set(WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES);

/** Select the first supported image from a file list, DataTransfer, or clipboardData. Process one image at a time and ignore unsupported types. */
export function pickImageFile(files: ArrayLike<File> | null | undefined): File | null {
  if (!files) return null;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (file && ACCEPTED_TYPES.has(file.type)) return file;
  }
  return null;
}

export function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 ** 2)).toFixed(1)} MiB`;
}

const STYLE_NAME_PATTERN = /^[a-z][a-z0-9_-]*$/;

/** Validate a new CSS file name without its directory or extension. */
export function styleNameError(name: string, locale: Locale = DEFAULT_LOCALE): string | null {
  if (!STYLE_NAME_PATTERN.test(name)) {
    return translate(messages, locale, "stylenameerror.theNameMustStartWithALowercaseLetterAnd");
  }
  return null;
}

/** Validate canonical assets/*.webp paths using the server contract. */
export function assetPathError(path: string, locale: Locale = DEFAULT_LOCALE): string | null {
  if (path === WORKSHOP_DYMOD_COVER_ASSET_PATH) {
    return translate(messages, locale, "assetpatherror.uploadOrReplaceThePublicCoverInBasicInformation");
  }
  if (!assetPathSchemaV1.safeParse(path).success) {
    return translate(messages, locale, "assetpatherror.thePathMustLookLikeAssetsNameWebpDirectory");
  }
  return null;
}

/** Return an unused canonical asset path. Keep an available preferred path; otherwise increment the file-name suffix until free. */
export function uniqueAssetPath(
  existingPaths: readonly string[],
  preferred: string = 'assets/image.webp',
): string {
  const taken = new Set(existingPaths);
  if (!taken.has(preferred)) return preferred;
  const extension = preferred.endsWith('.webp') ? '.webp' : '';
  const stem = extension ? preferred.slice(0, -extension.length) : preferred;
  for (let index = 2; ; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (!taken.has(candidate)) return candidate;
  }
}
