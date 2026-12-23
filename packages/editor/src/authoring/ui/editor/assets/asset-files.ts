'use client';

import { messages } from '../messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { assetPathSchemaV1, stylePathSchemaV1 } from '@daoyuan/domain/mod-content/primitives';

/**
 * Shared by file-input accept, drag-and-drop, and paste. The extensions let
 * pickers offer files whose MIME type the platform doesn't know.
 */
export const WORKSHOP_IMAGE_ACCEPT = [
  ...WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
].join(',');

/**
 * `File.type` is only a label from the file name or the picker, so it only
 * ranks candidates: the upload reads the bytes and decides. Non-standard
 * aliases of the supported types still count as labelled images.
 */
const LABELLED_IMAGE_TYPES: ReadonlySet<string> = new Set([
  ...WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  'image/jpg',
  'image/pjpeg',
  'image/x-png',
]);

/** Platforms report these when they can't tell; the bytes may still be a supported image. */
const UNLABELLED_TYPES: ReadonlySet<string> = new Set(['', 'application/octet-stream']);

/**
 * Select one image from a file list, DataTransfer, or clipboardData: the first
 * file labelled as a supported image, else the first file with no usable label.
 * Files labelled as another format (GIF, SVG, text) are ignored.
 */
export function pickImageFile(files: ArrayLike<File> | null | undefined): File | null {
  if (!files) return null;
  let unlabelled: File | null = null;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file) continue;
    const type = file.type.toLowerCase();
    if (LABELLED_IMAGE_TYPES.has(type)) return file;
    if (unlabelled === null && UNLABELLED_TYPES.has(type)) unlabelled = file;
  }
  return unlabelled;
}

/**
 * The files of an author's selection to upload: those that may be images, or
 * the first file when none may be, so the upload reads it and says why it is
 * refused. Choosing nothing stays nothing.
 */
export function selectedImageFiles(files: ArrayLike<File> | null | undefined): File[] {
  const selected = Array.from(files ?? []);
  const images = selected.filter((file) => pickImageFile([file]) !== null);
  return images.length > 0 ? images : selected.slice(0, 1);
}

/** {@link selectedImageFiles} for a surface that takes one image. */
export function selectedImageFile(files: ArrayLike<File> | null | undefined): File | null {
  return pickImageFile(files) ?? files?.[0] ?? null;
}

export function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 ** 2)).toFixed(1)} MiB`;
}

/** The canonical path of a new CSS file named without its directory or extension. */
export function stylePathForName(name: string): string {
  return `assets/${name}.css`;
}

/** Validate a new CSS file name without its directory or extension. */
export function styleNameError(name: string, locale: Locale = DEFAULT_LOCALE): string | null {
  if (!stylePathSchemaV1.safeParse(stylePathForName(name)).success) {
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
