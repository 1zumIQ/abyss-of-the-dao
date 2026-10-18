import {
  WORKSHOP_COVER_ASSET_PATH,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
} from '@/modules/assets/domain';
import { assetPathSchemaV1 } from '@/modules/content/domain';

/** file input 的 accept 值与拖拽/粘贴共用的可上传图片类型。 */
export const WORKSHOP_IMAGE_ACCEPT = WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES.join(',');

const ACCEPTED_TYPES: ReadonlySet<string> = new Set(WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES);

/**
 * 从文件选择、拖拽 DataTransfer 或粘贴 clipboardData 中取第一张可上传图片。
 * 一次只处理一张；不支持的类型直接忽略。
 */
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

/** 新建 CSS 文件名（不含目录与扩展名）的本地校验。 */
export function styleNameError(name: string): string | null {
  if (!STYLE_NAME_PATTERN.test(name)) {
    return '名称需以小写字母开头，只能包含小写字母、数字、- 与 _。';
  }
  return null;
}

/** 资源规范路径（assets/*.webp）的本地校验，与服务端契约同源。 */
export function assetPathError(path: string): string | null {
  if (path === WORKSHOP_COVER_ASSET_PATH) {
    return '公开封面请在“基本信息”中上传或替换。';
  }
  if (!assetPathSchemaV1.safeParse(path).success) {
    return '路径需形如 assets/name.webp，目录与文件名只能包含小写字母、数字、- 与 _。';
  }
  return null;
}
