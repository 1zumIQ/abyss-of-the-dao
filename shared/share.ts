export const SHARE_MESSAGE_MAX_LENGTH = 100;
export const SHARE_FRAGMENT_MAX_LENGTH = 800;
export const DEFAULT_SHARE_MESSAGE = '这个人什么都没有说喵~';

export function normalizeDirectShareText(value: string | null | undefined): string | undefined {
  return value?.replace(/\+/g, ' ');
}

export function normalizeShareId(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value.trim() : undefined;
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) return undefined;
  return id;
}

export function normalizeShareMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const message = value.trim().slice(0, SHARE_MESSAGE_MAX_LENGTH);
  return message || undefined;
}

export function getShareMessageDisplayText(value: unknown): string {
  return normalizeShareMessage(value) ?? DEFAULT_SHARE_MESSAGE;
}

export function normalizeShareFragment(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const fragment = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, SHARE_FRAGMENT_MAX_LENGTH);
  return fragment || undefined;
}
